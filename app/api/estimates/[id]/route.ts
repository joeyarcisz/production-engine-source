import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, requireAdminUser, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import {
  computeLineTotalCents,
  recomputeEstimateTotalsAndSyncScenario,
  validatePercentUnitRate,
} from "@/lib/estimate-utils";
import { PERCENT_RATE_TYPES } from "@/lib/catalog-constants";
import { CatalogCategory, RateType } from "@prisma/client";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { toEstimateDollars, toLineItemDollars } from "@/lib/estimate-dollars";
import {
  positiveDaysField,
  positiveQuantityField,
  rateDollarsField,
} from "@/lib/money-fields";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import { isEstimateDateOnlyExpired } from "@/lib/estimate-shoot-window";
import { estimateStatusLabel } from "@/lib/estimate-status";
import { clientIdForLinkedContact } from "@/lib/crm";
import { OPEN_OFFER_STATUSES } from "@/lib/scenario-options";
import {
  MISSING_VERSION_MESSAGE,
  STALE_ESTIMATE_CODE,
  STALE_ESTIMATE_MESSAGE,
  STALE_ESTIMATE_RECOVERY,
  StaleEstimateError,
  claimEstimateAtVersion,
  decideEstimateVersion,
} from "@/lib/estimate-save";

// PE seam (C2 hardening): the donor bulk sync consumed body.lineItems raw, so
// a JSON null/NaN unitRate coerced through Math.round(null * 100) into 0
// cents and silently zeroed stored rates. Parse the array through Zod
// (mirrors estimateLineItemCreateSchema in app/api/estimates/[id]/items) so
// bad money fields 400 instead. Rates are DOLLARS here (percent points for
// PERCENT_* types) and may be fractional, hence rateDollarsField.
const bulkLineItemSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  catalogItemId: z.string().min(1).max(64).nullable().optional(),
  name: z.string().max(200),
  category: z.nativeEnum(CatalogCategory),
  department: z.string().trim().max(120).nullable().optional(),
  rateType: z.nativeEnum(RateType).optional(),
  unitRate: rateDollarsField,
  baseRate: rateDollarsField.nullable().optional(),
  markupPercent: z.number().finite().min(0).max(1_000).nullable().optional(),
  isOwnerLabor: z.boolean().optional(),
  taxable: z.boolean().optional(),
  quantity: positiveQuantityField.nullable().optional(),
  days: positiveDaysField.nullable().optional(),
  sortOrder: z.number().int().min(0).max(9_999).optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});
const bulkLineItemsSchema = z.array(bulkLineItemSchema);

/**
 * Optimistic concurrency for this route lives in lib/estimate-save.ts so the
 * guarantee can be proved under real parallel transactions: this route body
 * needs Next's request context for `cookies()` and cannot be called from a
 * test. The route keeps auth, parsing, and the HTTP contract.
 */
function staleResponse() {
  return NextResponse.json(
    {
      code: STALE_ESTIMATE_CODE,
      error: STALE_ESTIMATE_MESSAGE,
      recovery: STALE_ESTIMATE_RECOVERY,
    },
    { status: 409 },
  );
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;

    const estimate = await prisma.estimate.findFirst({
      where: { id },
      include: {
        contact: { select: { id: true, name: true, company: true, email: true } },
        opportunity: { select: { id: true, title: true } },
        // deletedAt lets the client decide if the linked project is routable
        // before rendering "Open project budget" (a deleted project 404s).
        project: { select: { id: true, name: true, deletedAt: true } },
        lineItems: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          include: {
            catalogItem: {
              select: { id: true, name: true, isOwnerLabor: true, markupBps: true, baseRateCents: true },
            },
          },
        },
      },
    });

    if (!estimate) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    // PE seam (C2): rows store integer cents / basis points; the donor
    // builder payload is dollars (unitRate / lineTotal / baseRate /
    // markupPercent / total, nested catalogItem rates), so divide by 100
    // exactly once at this read boundary, the inverse of the write paths'
    // Math.round(x * 100).
    return NextResponse.json({
      ...toEstimateDollars(estimate),
      lineItems: estimate.lineItems.map(toLineItemDollars),
    });
  } catch (error) {
    logError({ route: "GET /api/estimates/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PUT_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const body = await request.json();

    // Optimistic concurrency: see lib/estimate-save.ts for the rule and why
    // a status-only flip is exempt.
    const decision = decideEstimateVersion(body);
    if (decision.kind === "invalid") {
      return NextResponse.json(
        { error: "version must be the ISO updatedAt timestamp this estimate was loaded with." },
        { status: 400 },
      );
    }
    if (decision.kind === "missing") {
      return NextResponse.json(
        { error: MISSING_VERSION_MESSAGE, recovery: "Reload the estimate and save again." },
        { status: 400 },
      );
    }
    const { expectedVersion, contentKeys } = decision;

    const existing = await prisma.estimate.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }
    // Cheap pre-flight so an obviously stale save fails before the parse work.
    // It is NOT the guard: the compare-and-set inside the transaction is, and
    // this read can go stale between here and there.
    if (expectedVersion && existing.updatedAt.getTime() !== expectedVersion.getTime()) {
      return staleResponse();
    }

    // Accepted estimates are locked: only status transitions are allowed so
    // the admin can un-accept a mis-click. Everything else flows through the
    // project's Budget tab from this point (ProjectBudget is seeded on promote).
    if (existing.status === "ACCEPTED") {
      // contentKeys already drops `version`: sending the concurrency token is
      // not an edit, so `{ status, version }` is still a status-only change.
      const onlyStatusChange =
        body.status !== undefined &&
        body.status !== "ACCEPTED" &&
        contentKeys.length === 0;
      if (!onlyStatusChange) {
        return NextResponse.json(
          {
            error:
              "Estimate is accepted and locked. Change status back to DRAFT or SENT to edit, or use the project's Budget tab to adjust figures from here.",
          },
          { status: 409 },
        );
      }
    }

    // Accepting is the award: it creates or links the project, dates it, and
    // emits estimate_accepted, all in /convert. A plain status write to
    // ACCEPTED did none of that and still locked the estimate, so the same
    // word meant two different things depending on where it was clicked.
    // Re-locking an unlocked estimate that already has its project is the one
    // plain write to ACCEPTED left: the award already happened.
    if (body.status === "ACCEPTED" && existing.status !== "ACCEPTED" && !existing.projectId) {
      return NextResponse.json(
        { error: "Accept the estimate with Accept · Create Project, which also creates its project." },
        { status: 409 },
      );
    }

    // Putting an offer back on the table means putting a live date on it.
    //
    // /api/cron/expire-estimates moves a lapsed offer to EXPIRED every night.
    // Flipping the status back to SENT without moving `validUntil` would look
    // like it worked and be undone by morning, and in the meantime the client's
    // own door stays shut: isExpired in lib/estimate-response.ts refuses an
    // approval on the date, not on the status. Refusing here says so once
    // instead of letting the producer find out twice.
    //
    // The candidate date mirrors the write at `data.validUntil` below, so a
    // PATCH that reopens AND extends in one call is allowed, which is what a
    // producer actually does. No timeZone argument: this runs in a stamped
    // scope and lib/dates.ts resolves the workspace zone from it.
    const nextStatus: unknown = body.status;
    if (
      typeof nextStatus === "string" &&
      (OPEN_OFFER_STATUSES as readonly string[]).includes(nextStatus) &&
      !(OPEN_OFFER_STATUSES as readonly string[]).includes(existing.status) &&
      isEstimateDateOnlyExpired(
        body.validUntil !== undefined
          ? body.validUntil
            ? new Date(body.validUntil)
            : null
          : existing.validUntil,
      )
    ) {
      return NextResponse.json(
        {
          error:
            "This estimate's valid-until date has already passed. Move that date forward in the same save to put the offer back on the table.",
        },
        { status: 422 },
      );
    }

    // Audit P1-3 (pdf-share.md): when an admin flips an estimate to DECLINED,
    // also null the viewToken so the public portal URL stops resolving. The
    // deal is dead; the link should be dead too.
    const transitioningToDeclined =
      body.status === "DECLINED" && existing.status !== "DECLINED";

    // Parse boundary: bad money fields (null/NaN/absurd rates) 400 here
    // instead of coercing to 0 cents and destroying stored data.
    let lineItems: z.infer<typeof bulkLineItemsSchema> | undefined;
    if (Array.isArray(body.lineItems)) {
      const parsedItems = bulkLineItemsSchema.safeParse(body.lineItems);
      if (!parsedItems.success) {
        return NextResponse.json(
          { error: formatZodError(parsedItems.error) },
          { status: 400 },
        );
      }
      lineItems = parsedItems.data;
      for (let i = 0; i < lineItems.length; i++) {
        const li = lineItems[i];
        const liRateType: RateType = li.rateType ?? "DAY";
        const percentRateError = validatePercentUnitRate(
          liRateType,
          li.unitRate,
        );
        if (percentRateError) {
          return NextResponse.json(
            { error: `Line ${i + 1}: ${percentRateError}` },
            { status: 400 },
          );
        }
      }
    }

    // Client-supplied RELATION FKs, validated in the caller's tenant before
    // they reach `data:` (the scoping extension never inspects FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, body.contactId],
      [prisma.opportunity, body.opportunityId],
      [prisma.project, body.projectId],
    ]);
    if (deniedRelation) return deniedRelation;

    // Linking a contact is what tells this estimate who the client is.
    const nextContactId =
      body.contactId !== undefined ? body.contactId || null : existing.contactId;
    const derivedClientId = await clientIdForLinkedContact({
      contactId: nextContactId,
      currentClientId: existing.clientId,
    });

    // Update estimate metadata + optionally sync line items in a single transaction
    const result = await prisma.$transaction(async (tx) => {
      const data = {
          title: body.title?.trim() ?? existing.title,
          status: body.status ?? existing.status,
          ...(derivedClientId ? { clientId: derivedClientId } : {}),
          contactId: body.contactId !== undefined ? (body.contactId || null) : existing.contactId,
          opportunityId: body.opportunityId !== undefined ? (body.opportunityId || null) : existing.opportunityId,
          projectId: body.projectId !== undefined ? (body.projectId || null) : existing.projectId,
          shootDays: body.shootDays !== undefined ? (body.shootDays != null ? Number(body.shootDays) : null) : existing.shootDays,
          validUntil: body.validUntil !== undefined ? (body.validUntil ? new Date(body.validUntil) : null) : existing.validUntil,
          notes: body.notes !== undefined ? (body.notes?.trim() || null) : existing.notes,
          clientNotes: body.clientNotes !== undefined ? (body.clientNotes?.trim() || null) : existing.clientNotes,
          viewMode: body.viewMode ?? undefined,
          ...(transitioningToDeclined
            ? { viewToken: null, viewTokenExpiresAt: null }
            : {}),
      };

      // The guard, and it must stay the FIRST write in this transaction: a
      // loser has to abort before the line-item sync below, or it would delete
      // the rows the winner just wrote.
      await claimEstimateAtVersion(tx, { id, expectedVersion, data });

      // Bulk line item sync: if lineItems array is provided, diff against existing
      if (lineItems) {
        const existingItems = await tx.estimateLineItem.findMany({
          where: { estimateId: id },
          select: { id: true },
        });
        const existingIds = new Set(existingItems.map((i) => i.id));
        const incomingIds = new Set(
          lineItems.filter((li) => li.id && existingIds.has(li.id)).map((li) => li.id)
        );

        // Delete items not in incoming array
        const toDelete = [...existingIds].filter((eid) => !incomingIds.has(eid));
        if (toDelete.length > 0) {
          await tx.estimateLineItem.deleteMany({
            where: { id: { in: toDelete } },
          });
        }

        // Update existing items + create new items.
        // Percent lines get a placeholder lineTotal of 0 here; the multi-pass
        // recompute below resolves them against the final non-percent base.
        for (let i = 0; i < lineItems.length; i++) {
          const li = lineItems[i];
          const qty = li.quantity != null ? li.quantity : 1;
          const days = li.days != null ? li.days : 1;
          const liRateType: RateType = li.rateType ?? "DAY";
          const isPercent = (PERCENT_RATE_TYPES as string[]).includes(liRateType);
          // PE seam (C2): convert the donor dollar payload to integer cents
          // ONCE, then do the line math in cents. Computing in dollars first
          // and multiplying by 100 afterwards rounded every line to a whole
          // dollar, so a $1,234.56 line stored 123500.
          const unitRateCents = Math.round(li.unitRate * 100);
          const lineTotalCents = isPercent
            ? 0
            : computeLineTotalCents(unitRateCents, qty, days, liRateType);

          if (li.id && existingIds.has(li.id)) {
            // Update existing
            await tx.estimateLineItem.update({
              where: { id: li.id },
              data: {
                name: li.name,
                category: li.category,
                department: li.department || null,
                rateType: li.rateType || "DAY",
                // PE seam (C2): the payload is dollars (donor convention);
                // integer cents at the boundary. Percent lines carry BASIS
                // POINTS in unitRateCents (donor stored the raw percent).
                unitRateCents,
                quantity: qty,
                days,
                lineTotalCents,
                sortOrder: i,
                notes: li.notes || null,
                catalogItemId: li.catalogItemId || null,
                baseRateCents: li.baseRate != null ? Math.round(li.baseRate * 100) : null,
                markupBps: li.markupPercent != null ? Math.round(li.markupPercent * 100) : null,
                isOwnerLabor: li.isOwnerLabor ?? false,
                taxable: li.taxable ?? false,
              },
            });
          } else {
            // Create new. tenantId from parent estimate; extension re-stamps
            // from session context as defense-in-depth.
            await tx.estimateLineItem.create({
              data: {
                tenantId: existing.tenantId,
                estimateId: id,
                name: li.name,
                category: li.category,
                department: li.department || null,
                rateType: li.rateType || "DAY",
                // PE seam (C2): dollars in the payload, cents at the write;
                // percent lines carry basis points in unitRateCents.
                unitRateCents,
                quantity: qty,
                days,
                lineTotalCents,
                sortOrder: i,
                notes: li.notes || null,
                catalogItemId: li.catalogItemId || null,
                baseRateCents: li.baseRate != null ? Math.round(li.baseRate * 100) : null,
                markupBps: li.markupPercent != null ? Math.round(li.markupPercent * 100) : null,
                isOwnerLabor: li.isOwnerLabor ?? false,
                taxable: li.taxable ?? false,
              },
            });
          }
        }

        // Multi-pass recompute: resolves percent-line lineTotals against the
        // final non-percent base, then writes Estimate.totalCents +
        // BidScenario.totalCents.
        await recomputeEstimateTotalsAndSyncScenario(tx, id);
      }

      // Re-read rather than returning the row the update produced: the totals
      // recompute above writes Estimate.totalCents, which bumps updatedAt
      // again. The builder stores the returned updatedAt as the version for
      // its NEXT save, so handing back a value the row no longer has would
      // make the producer's own second save look stale.
      return tx.estimate.findFirstOrThrow({ where: { id } });
    });

    if (body.status && body.status !== existing.status) {
      const statusLabel = estimateStatusLabel(body.status);
      await logActivity({
        type: "note",
        description: `Estimate ${existing.estimateNumber} marked as ${statusLabel}`,
        contactId: result.contactId ?? undefined,
        opportunityId: result.opportunityId ?? undefined,
      });
    }

    // PostHog: fire ESTIMATE_GENERATED when the editor changes line items or
    // headline figures. Mirrors the scope-engine path so the funnel includes
    // both AI-generated and hand-built estimates.
    if (lineItems) {
      trackServerEvent(
        Events.ESTIMATE_GENERATED,
        { distinctId: user.id, tenantId: user.tenantId },
        {
          estimateId: result.id,
          estimateLineItemCount: lineItems.length,
          estimateTotalCents: result.totalCents,
          userRole: user.role,
        },
      );
    }

    // PE seam (C2): donor dollar contract on the response row too.
    return NextResponse.json(toEstimateDollars(result));
  } catch (error) {
    // A lost race is a normal outcome, not a fault: answer the producer
    // truthfully instead of logging it as a 500.
    if (error instanceof StaleEstimateError) return staleResponse();
    logError({ route: "PUT /api/estimates/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;

    const existing = await prisma.estimate.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    if (existing.status === "ACCEPTED") {
      return NextResponse.json(
        {
          error:
            "Cannot delete an accepted estimate. Change status back to DRAFT or SENT first.",
        },
        { status: 409 },
      );
    }

    await prisma.estimate.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/estimates/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PUT = withTenantRoute(PUT_inner);
export const DELETE = withTenantRoute(DELETE_inner);
