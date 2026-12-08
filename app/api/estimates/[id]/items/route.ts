import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import {
  computeLineTotalCents,
  getReferenceTotalForPercent,
  recomputeEstimateTotalsAndSyncScenario,
  validatePercentUnitRate,
} from "@/lib/estimate-utils";
import { PERCENT_RATE_TYPES } from "@/lib/catalog-constants";
import { nextSortOrder } from "@/lib/estimate-line-order";
import { RateType } from "@prisma/client";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  estimateLineItemCreateSchema,
  formatZodError,
} from "@/lib/validations";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id: estimateId } = await params;
    const parsed = estimateLineItemCreateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const input = parsed.data;

    const estimate = await prisma.estimate.findFirst({ where: { id: estimateId } });
    if (!estimate) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    // Mirror the lock guard on the parent PUT route. Without this, the line-
    // item sub-routes would let a producer mutate an accepted estimate's
    // total silently by hitting this endpoint directly.
    if (estimate.status === "ACCEPTED") {
      return NextResponse.json(
        {
          error:
            "Estimate is accepted and locked. Change status back to DRAFT or SENT to edit, or use the project's Budget tab.",
        },
        { status: 409 },
      );
    }

    let name = input.name;
    let category = input.category;
    let department = input.department ?? null;
    let rateType: RateType = input.rateType ?? "DAY";
    let unitRate = input.unitRate;
    let baseRate = input.baseRate ?? null;
    let markupPercent = input.markupPercent ?? null;
    let isOwnerLabor = input.isOwnerLabor ?? false;
    const taxable = input.taxable ?? false;

    if (input.catalogItemId) {
      const catalogItem = await prisma.catalogItem.findFirst({
        where: { id: input.catalogItemId },
      });
      if (!catalogItem) {
        return NextResponse.json({ error: "Catalog item not found" }, { status: 404 });
      }
      name = name || catalogItem.name;
      category = category || catalogItem.category;
      department = department || catalogItem.department;
      rateType = input.rateType ?? catalogItem.rateType;
      // PE seam (C2): the catalog stores integer cents / basis points; this
      // route's payload domain is donor dollars (percent points for percent
      // rate types), so divide by 100 on the read.
      unitRate = unitRate ?? catalogItem.billRateCents / 100;
      baseRate = input.baseRate ?? catalogItem.baseRateCents / 100;
      markupPercent = input.markupPercent ?? catalogItem.markupBps / 100;
      isOwnerLabor = input.isOwnerLabor ?? catalogItem.isOwnerLabor;
    }

    if (!name) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (!category) {
      return NextResponse.json({ error: "Category is required" }, { status: 400 });
    }
    if (unitRate == null) {
      return NextResponse.json({ error: "Unit rate is required" }, { status: 400 });
    }
    const percentRateError = validatePercentUnitRate(rateType, unitRate);
    if (percentRateError) {
      return NextResponse.json({ error: percentRateError }, { status: 400 });
    }

    const quantity = input.quantity ?? 1;
    const days = input.days ?? 1;
    const isPercent = (PERCENT_RATE_TYPES as string[]).includes(rateType);
    const referenceTotal = isPercent
      ? await getReferenceTotalForPercent(prisma, estimateId, undefined, rateType)
      : undefined;
    // PE seam (C2): convert to integer cents ONCE, then do the line math in
    // cents. `referenceTotal` for percent lines is already cents, and
    // unitRateCents is basis points there, so computeLineTotalCents returns
    // cents for every rate type.
    const unitRateCents = Math.round(unitRate * 100);
    const lineTotalCents = computeLineTotalCents(
      unitRateCents,
      quantity,
      days,
      rateType,
      referenceTotal,
    );

    // Read the current tail so the new row lands after it. findMany, not an
    // aggregate, because the tenant-scope Prisma extension is what keeps this
    // inside the caller's workspace.
    const existingSortOrders = await prisma.estimateLineItem.findMany({
      where: { estimateId },
      select: { sortOrder: true },
    });

    const lineItem = await prisma.estimateLineItem.create({
      data: {
        // tenantId from parent estimate; extension re-stamps from session
        // context as defense-in-depth.
        tenantId: estimate.tenantId,
        estimateId,
        catalogItemId: input.catalogItemId ?? null,
        name: name.trim(),
        category,
        department: department?.trim() || null,
        rateType,
        // PE seam (C2): dollars in the payload, integer cents at the write;
        // percent lines carry BASIS POINTS in unitRateCents (donor stored the
        // raw percent).
        unitRateCents,
        quantity,
        days,
        lineTotalCents,
        // Append past the last row rather than defaulting to 0. Every row this
        // route created used to land on 0, tied with each other and ahead of
        // the rows a builder save had numbered, and `orderBy: sortOrder` alone
        // returns ties in an arbitrary order. The producer's order changed on
        // reload, and two producers appending at once could not be told apart.
        sortOrder: input.sortOrder ?? nextSortOrder(existingSortOrders),
        notes: input.notes?.trim() || null,
        baseRateCents: baseRate != null ? Math.round(baseRate * 100) : null,
        markupBps: markupPercent != null ? Math.round(markupPercent * 100) : null,
        isOwnerLabor,
        taxable,
      },
    });

    await recomputeEstimateTotalsAndSyncScenario(prisma, estimateId);

    try {
      await logActivity({
        type: "updated",
        description: `Added estimate line item`,
        opportunityId: estimate.opportunityId ?? undefined,
      });
    } catch (actErr) {
      logError({ route: "POST /api/estimates/[id]/items (activity)" }, actErr);
    }

    return NextResponse.json(lineItem, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/estimates/[id]/items" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
