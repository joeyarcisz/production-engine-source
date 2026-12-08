/**
 * Build a bid scenario by hand: the manual builder, with no model involved.
 *
 * This is the first caller of the three modules that landed in #1164 and had
 * nothing calling them. A producer picks catalog rows, counts, and days; the
 * server prices it. `loadRateBook` reads the tenant's catalog, `assembleBid`
 * resolves every dollar from that book, and `toPersistableLines` converts cents
 * into the estimator's dollar columns.
 *
 * The request body carries no money. Not "should not", cannot: a
 * `BidLineRequest` has no rate, price, total, or amount field, so a client that
 * posts one is simply never read. That is the same guarantee the generation
 * path will get for free when it is built on top of this, which is why the
 * manual builder is worth building first.
 *
 * Two things are deliberately left to existing GLM code rather than
 * reimplemented:
 *
 *   - percent lines are inserted with `lineTotal: 0` and then resolved by
 *     `recomputeEstimateTotalsAndSyncScenario`, exactly as
 *     lib/scope-estimate-generation.ts does. Writing our own total here would
 *     let a bid and the budget it promotes into disagree.
 *   - `generateEstimateNumberInTx` allocates the number under the same advisory
 *     lock every other creation path uses, in this tenant's own namespace.
 */
import { NextResponse } from "next/server";
import { assertRelationTenants } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireProductApiUser } from "@/lib/prod-co-bid/product-auth";
import { loadRateBook } from "@/lib/prod-co-bid/rate-book";
import {
  assembleBid,
  UNIT_BID_RATE_TYPES,
  type BidLineRequest,
} from "@/lib/prod-co-bid/bid-assembly";
import {
  toPersistableLines,
  toStoredTotal,
} from "@/lib/prod-co-bid/bid-persistence";
import { SCENARIO_LABELS } from "@/lib/prod-co-bid/bid-detail";
import {
  persistReviewedScopeInTx,
  reviewedScopeSchema,
} from "@/lib/prod-co-bid/reviewed-scope";
import { validateBidFigures } from "@/lib/bid-provenance";
import { generateEstimateNumberInTx } from "@/lib/estimate-number";
import { recomputeEstimateTotalsAndSyncScenario } from "@/lib/estimate-utils";
import { sanitizeEstimateText } from "@/lib/estimate-text";

export const dynamic = "force-dynamic";

/**
 * Note what this schema cannot express. There is no rate, unitRate, price,
 * amount, total, or lineTotal key, and `.strict()` rejects a body that carries
 * one rather than ignoring it, so a caller trying to set a price gets a 400
 * that names the field instead of a silently correct-looking bid.
 */
const lineSchema = z
  .object({
    label: z.string().min(1).max(200),
    quantity: z.number().finite().positive(),
    days: z.number().finite().positive(),
    catalogItemId: z.string().min(1).optional(),
    chunkId: z.string().min(1).optional(),
    // Read only for a retrieval line. A catalog line takes both from its row.
    rateType: z.enum(UNIT_BID_RATE_TYPES).optional(),
    category: z.string().min(1).optional(),
  })
  .strict()
  .refine((l) => Boolean(l.catalogItemId) !== Boolean(l.chunkId), {
    message: "a line needs exactly one of catalogItemId or chunkId",
  });

const bodySchema = z
  .object({
    briefId: z.string().min(1),
    label: z.enum(SCENARIO_LABELS),
    title: z.string().min(1).max(300).optional(),
    description: z.string().max(2000).optional(),
    lines: z.array(lineSchema).min(1).max(400),
    reviewedScope: reviewedScopeSchema.optional(),
  })
  .strict()
  .refine((body) => body.reviewedScope === undefined || body.label === "B", {
    path: ["reviewedScope"],
    message: "reviewedScope is allowed only for Option B",
  });

async function POSTInner(request: Request) {
  const auth = await requireProductApiUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid bid request.",
          nextAction: "Review the option fields and save again.",
        },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // findFirst, not findUnique: findUnique is outside the extension's
    // FILTER_OPERATIONS, so a primary-key lookup would return another tenant's
    // brief. __tests__/prod-co-bid-tenant-reads.test.ts guards this.
    const brief = await prisma.brief.findFirst({
      where: { id: body.briefId },
      select: { id: true, title: true, contactId: true, clientId: true },
    });
    if (!brief) {
      return NextResponse.json(
        {
          error: "Bid not found.",
          nextAction: "Return to your bids and open one you can access.",
        },
        { status: 404 },
      );
    }

    // Every catalog id the request named, checked inside this workspace before
    // any of them reaches a stored bid line. The rate book is loaded per tenant,
    // so a foreign id would fail assembly anyway, but "fails assembly" is not
    // the same promise as "cannot be attached", and only this one is auditable.
    const denied = await assertRelationTenants(
      Array.from(
        new Set(
          body.lines
            .map((l) => l.catalogItemId)
            .filter((id): id is string => Boolean(id)),
        ),
      ).map((catalogItemId) => [prisma.catalogItem, catalogItemId] as const),
    );
    if (denied) return denied;

    const { book, skipped } = await loadRateBook(user.tenantId);

    const requests: BidLineRequest[] = body.lines.map((l) => ({
      label: l.label,
      quantity: l.quantity,
      days: l.days,
      rateType: l.rateType,
      category: l.category,
      source: l.catalogItemId
        ? { kind: "catalog", catalogItemId: l.catalogItemId }
        : { kind: "retrieval", chunkId: l.chunkId as string },
    }));

    const bid = assembleBid(requests, book);
    if (!bid.ok) {
      // A named catalog row that the loader refused is the confusing case: the
      // failure reads "not in the rate book" while the row plainly exists. Hand
      // back the reason it was refused so a producer is not left guessing.
      const refused = skipped.filter((s) =>
        bid.failures.some((f) => f.reason.includes(s.id)),
      );
      return NextResponse.json(
        {
          error: "Could not price this bid.",
          nextAction:
            "Review the selected rates and quantities, then save again.",
          failures: bid.failures,
          refused,
        },
        { status: 400 },
      );
    }

    // Second layer. The shape above makes an invented figure unauthorable; this
    // proves every figure that came out the other side still carries a source.
    const untraceable = validateBidFigures([
      ...bid.lines.map((l) => l.unitRateCents),
      ...bid.lines.map((l) => l.lineTotalCents),
      bid.subtotalCents,
      bid.grandTotalCents,
    ]);
    if (untraceable.length > 0) {
      logError(
        { route: "POST /api/prod-co-bid/scenarios" },
        new Error(
          `Assembled bid carried ${untraceable.length} untraceable figures`,
        ),
      );
      return NextResponse.json(
        {
          error: "Refusing to save a bid with untraceable figures.",
          nextAction: "Build the option manually or contact support.",
        },
        { status: 500 },
      );
    }

    const rows = toPersistableLines(bid);
    const storedTotal = toStoredTotal(bid);
    const isPercent = (t: string) => t.startsWith("PERCENT_OF_");

    const created = await prisma.$transaction(async (tx) => {
      const estimateNumber = await generateEstimateNumberInTx(
        tx,
        user.tenantId,
      );

      const estimate = await tx.estimate.create({
        data: {
          tenantId: user.tenantId,
          briefId: brief.id,
          clientId: brief.clientId,
          estimateNumber,
          title: sanitizeEstimateText(
            body.title ?? `${brief.title}: Scenario ${body.label}`,
          ),
          status: "DRAFT",
          contactId: brief.contactId,
          totalCents: 0,
          lineItems: {
            create: rows.map((r) => ({
              tenantId: user.tenantId,
              name: sanitizeEstimateText(r.name),
              category: r.category,
              rateType: r.rateType,
              unitRateCents: r.unitRateCents,
              quantity: r.quantity,
              days: r.days,
              // Percent lines are resolved by the recompute below, against the
              // final non-percent base. Same as the generation path.
              lineTotalCents: isPercent(r.rateType) ? 0 : r.lineTotalCents,
              notes: r.notes,
              isOwnerLabor: r.isOwnerLabor,
              catalogItemId: r.catalogItemId,
              sortOrder: r.sortOrder,
            })),
          },
        },
        select: { id: true, estimateNumber: true },
      });

      if (body.reviewedScope) {
        await persistReviewedScopeInTx(tx, {
          tenantId: user.tenantId,
          briefId: brief.id,
          estimateId: estimate.id,
          reviewedScope: body.reviewedScope,
        });
      }

      // BidScenario has no compound unique on (briefId, label), so this is an
      // explicit find-then-write rather than an upsert. Both branches run
      // inside the transaction, so a concurrent rebuild of the same scenario
      // serializes rather than producing a duplicate A/B/C row.
      const existing = await tx.bidScenario.findFirst({
        where: { briefId: brief.id, label: body.label },
        select: { id: true },
      });

      const scenario = existing
        ? await tx.bidScenario.update({
            where: { id: existing.id },
            data: {
              // Rebuilding a scenario repoints it at the new estimate. The old
              // one is left in place rather than deleted: it may already have
              // been sent, and a viewToken a client holds must keep resolving.
              estimateId: estimate.id,
              ...(body.title
                ? { title: sanitizeEstimateText(body.title) }
                : {}),
              ...(body.description !== undefined
                ? { description: body.description }
                : {}),
            },
            select: { id: true },
          })
        : await tx.bidScenario.create({
            data: {
              tenantId: user.tenantId,
              briefId: brief.id,
              label: body.label,
              title: sanitizeEstimateText(
                body.title ?? `Scenario ${body.label}`,
              ),
              description: body.description ?? null,
              estimateId: estimate.id,
              totalCents: 0,
            },
            select: { id: true },
          });

      const total = await recomputeEstimateTotalsAndSyncScenario(
        tx,
        estimate.id,
      );

      return {
        estimateId: estimate.id,
        estimateNumber: estimate.estimateNumber,
        scenarioId: scenario.id,
        total,
      };
    });

    // The assembler and the live recompute must agree. They compute the same
    // arithmetic from different units, so a mismatch means one of the two unit
    // boundaries moved, which is the failure this whole subsystem exists around.
    if (created.total !== storedTotal) {
      logError(
        { route: "POST /api/prod-co-bid/scenarios" },
        new Error(
          `Total drift on ${created.estimateNumber}: assembled ${storedTotal}, recomputed ${created.total}`,
        ),
      );
    }

    return NextResponse.json(
      {
        ...created,
        total: created.total / 100,
        assembledTotal: storedTotal / 100,
        skippedCatalogRows: skipped.length,
      },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/prod-co-bid/scenarios" }, error);
    return NextResponse.json(
      {
        error: "Could not save this bid.",
        nextAction:
          "Try saving again. Your previous saved option is unchanged.",
      },
      { status: 500 },
    );
  }
}

/**
 * withTenantRoute is the load-bearing scope: requireProductApiUser calls
 * requireAdminUser, whose enterTenantScope (enterWith) does NOT reach this
 * body's continuation after the await. Without this wrapper every scoped
 * query below throws TenantContextError and the route 500s.
 */
export const POST = withTenantRoute(POSTInner);
