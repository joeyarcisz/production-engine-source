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
import { RateType } from "@prisma/client";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  estimateLineItemUpdateSchema,
  formatZodError,
} from "@/lib/validations";

async function PUT_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id: estimateId, itemId } = await params;
    const parsed = estimateLineItemUpdateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const input = parsed.data;

    const existing = await prisma.estimateLineItem.findFirst({ where: { id: itemId } });
    if (!existing || existing.estimateId !== estimateId) {
      return NextResponse.json({ error: "Line item not found" }, { status: 404 });
    }

    const parentEstimate = await prisma.estimate.findFirst({
      where: { id: estimateId },
      select: { status: true },
    });
    if (parentEstimate?.status === "ACCEPTED") {
      return NextResponse.json(
        {
          error:
            "Estimate is accepted and locked. Change status back to DRAFT or SENT to edit.",
        },
        { status: 409 },
      );
    }

    // PE seam (C2): the stored value is integer cents (basis points for
    // percent lines); convert back to donor units (dollars / percent points)
    // so the donor math in computeLineTotal and validatePercentUnitRate
    // keeps working unchanged.
    const unitRate = input.unitRate ?? existing.unitRateCents / 100;
    const quantity = input.quantity ?? existing.quantity;
    const days = input.days ?? existing.days;
    const rateType: RateType = input.rateType ?? existing.rateType;
    const percentRateError = validatePercentUnitRate(rateType, unitRate);
    if (percentRateError) {
      return NextResponse.json({ error: percentRateError }, { status: 400 });
    }
    const isPercent = (PERCENT_RATE_TYPES as string[]).includes(rateType);
    // For PERCENT_OF_* lines, the in-flight row's stale lineTotal must be
    // excluded from the reference base so we don't double-count it.
    const referenceTotal = isPercent
      ? await getReferenceTotalForPercent(prisma, estimateId, itemId, rateType)
      : undefined;
    // PE seam (C2): convert to integer cents ONCE, then do the line math in
    // cents. Computing in dollars and multiplying by 100 afterwards rounded
    // every line to a whole dollar.
    const unitRateCents = Math.round(unitRate * 100);
    const lineTotalCents = computeLineTotalCents(
      unitRateCents,
      quantity,
      days,
      rateType,
      referenceTotal,
    );

    const updated = await prisma.estimateLineItem.update({
      where: { id: itemId },
      data: {
        name: input.name?.trim() ?? existing.name,
        category: input.category ?? existing.category,
        department:
          input.department !== undefined
            ? (input.department?.trim() || null)
            : existing.department,
        rateType,
        // PE seam (C2): the payload is dollars (donor convention); integer
        // cents at the write boundary. Percent lines carry BASIS POINTS in
        // unitRateCents (donor stored the raw percent).
        unitRateCents,
        quantity,
        days,
        lineTotalCents,
        sortOrder: input.sortOrder ?? existing.sortOrder,
        notes:
          input.notes !== undefined ? (input.notes?.trim() || null) : existing.notes,
        baseRateCents:
          input.baseRate !== undefined
            ? input.baseRate == null
              ? null
              : Math.round(input.baseRate * 100)
            : existing.baseRateCents,
        markupBps:
          input.markupPercent !== undefined
            ? input.markupPercent == null
              ? null
              : Math.round(input.markupPercent * 100)
            : existing.markupBps,
        isOwnerLabor: input.isOwnerLabor ?? existing.isOwnerLabor,
        taxable: input.taxable ?? existing.taxable,
      },
    });

    await recomputeEstimateTotalsAndSyncScenario(prisma, estimateId);

    const estimateForActivity = await prisma.estimate.findFirst({
      where: { id: estimateId },
      select: { opportunityId: true },
    }).catch(() => null);

    try {
      await logActivity({
        type: "updated",
        description: `Updated estimate line`,
        opportunityId: estimateForActivity?.opportunityId ?? undefined,
      });
    } catch (actErr) {
      logError({ route: "PUT /api/estimates/[id]/items/[itemId] (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PUT /api/estimates/[id]/items/[itemId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id: estimateId, itemId } = await params;

    const existing = await prisma.estimateLineItem.findFirst({ where: { id: itemId } });
    if (!existing || existing.estimateId !== estimateId) {
      return NextResponse.json({ error: "Line item not found" }, { status: 404 });
    }

    const parentEstimate = await prisma.estimate.findFirst({
      where: { id: estimateId },
      select: { status: true },
    });
    if (parentEstimate?.status === "ACCEPTED") {
      return NextResponse.json(
        {
          error:
            "Estimate is accepted and locked. Change status back to DRAFT or SENT to edit.",
        },
        { status: 409 },
      );
    }

    await prisma.estimateLineItem.delete({ where: { id: itemId } });
    await recomputeEstimateTotalsAndSyncScenario(prisma, estimateId);

    const estimateForActivity = await prisma.estimate.findFirst({
      where: { id: estimateId },
      select: { opportunityId: true },
    }).catch(() => null);

    try {
      await logActivity({
        type: "updated",
        description: `Removed estimate line`,
        opportunityId: estimateForActivity?.opportunityId ?? undefined,
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/estimates/[id]/items/[itemId] (activity)" }, actErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/estimates/[id]/items/[itemId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PUT = withTenantRoute(PUT_inner);
export const DELETE = withTenantRoute(DELETE_inner);
