import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { computeBillRate, validatePercentUnitRate } from "@/lib/estimate-utils";
import { catalogRateError } from "@/lib/estimate-line-math";
import {
  normalizeMarketBenchmarkText,
  validateMarketBenchmarkMetadata,
  validateMarketBenchmarkRanges,
} from "@/lib/catalog-market-benchmarks";
import { dollarsToCents } from "@/lib/money";
import { logError } from "@/lib/logger";
import type { CatalogItem, RateType } from "@prisma/client";

// PE seam (C2): DB carries integer cents/bps; the donor UI speaks dollars and
// whole percents. Hydrate existing rows back to the donor domain so the donor
// math runs unchanged, convert to cents exactly once at the write, and map the
// response back to donor dollars for the catalog UI.
function toDonorShape(item: CatalogItem) {
  const {
    baseRateCents,
    markupBps,
    billRateCents,
    lowRateCents,
    highRateCents,
    regionalLowRateCents,
    regionalHighRateCents,
    nationalLowRateCents,
    nationalHighRateCents,
    ...rest
  } = item;
  return {
    ...rest,
    baseRate: baseRateCents / 100,
    markupPercent: markupBps / 100,
    billRate: billRateCents / 100,
    lowRate: lowRateCents == null ? null : lowRateCents / 100,
    highRate: highRateCents == null ? null : highRateCents / 100,
    regionalLowRate:
      regionalLowRateCents == null ? null : regionalLowRateCents / 100,
    regionalHighRate:
      regionalHighRateCents == null ? null : regionalHighRateCents / 100,
    nationalLowRate:
      nationalLowRateCents == null ? null : nationalLowRateCents / 100,
    nationalHighRate:
      nationalHighRateCents == null ? null : nationalHighRateCents / 100,
  };
}

async function PUT_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const body = await request.json();

    const existing = await prisma.catalogItem.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Catalog item not found" }, { status: 404 });
    }

    const baseRate = body.baseRate ?? existing.baseRateCents / 100;
    const markupPercent = body.markupPercent ?? existing.markupBps / 100;
    const isOwnerLabor = body.isOwnerLabor ?? existing.isOwnerLabor;
    const rateType: RateType = body.rateType ?? existing.rateType;

    // Only re-check the amount when the request actually touches it. A PATCH
    // that only flips `active` resolves baseRate from the stored row, and a
    // legacy $0 row must still be reactivatable rather than rejected here.
    if (
      body.baseRate !== undefined ||
      body.markupPercent !== undefined ||
      body.rateType !== undefined
    ) {
      const rateAmountError = catalogRateError(rateType, baseRate, markupPercent);
      if (rateAmountError) {
        return NextResponse.json({ error: rateAmountError }, { status: 400 });
      }
    }

    // A PATCH may send one end of a band, so the bands are resolved against
    // the stored row and the RESULT is validated. Checking only the incoming
    // fields would let a lone low rate through onto a row whose high is null
    // and leave the item permanently half-benchmarked.
    const benchmarkField = (
      field: string,
      incoming: unknown,
      current: number | null,
    ): number | null | { error: string } => {
      if (incoming === undefined) return current;
      if (incoming === null) return null;
      if (typeof incoming !== "number" || !Number.isFinite(incoming)) {
        return { error: `${field} must be a number` };
      }
      return dollarsToCents(incoming);
    };
    const resolved = {
      regionalLowRateCents: benchmarkField(
        "regionalLowRate",
        body.regionalLowRate,
        existing.regionalLowRateCents,
      ),
      regionalHighRateCents: benchmarkField(
        "regionalHighRate",
        body.regionalHighRate,
        existing.regionalHighRateCents,
      ),
      nationalLowRateCents: benchmarkField(
        "nationalLowRate",
        body.nationalLowRate,
        existing.nationalLowRateCents,
      ),
      nationalHighRateCents: benchmarkField(
        "nationalHighRate",
        body.nationalHighRate,
        existing.nationalHighRateCents,
      ),
    };
    for (const value of Object.values(resolved)) {
      if (value !== null && typeof value === "object") {
        return NextResponse.json({ error: value.error }, { status: 400 });
      }
    }
    const benchmarkCents = resolved as {
      regionalLowRateCents: number | null;
      regionalHighRateCents: number | null;
      nationalLowRateCents: number | null;
      nationalHighRateCents: number | null;
    };
    const benchmarkError =
      validateMarketBenchmarkRanges(benchmarkCents) ??
      validateMarketBenchmarkMetadata({
        benchmarkSource: body.benchmarkSource,
        benchmarkAsOf: body.benchmarkAsOf,
      });
    if (benchmarkError) {
      return NextResponse.json({ error: benchmarkError }, { status: 400 });
    }
    const percentRateError = validatePercentUnitRate(rateType, baseRate);
    if (percentRateError) {
      return NextResponse.json({ error: percentRateError }, { status: 400 });
    }
    const billRate = computeBillRate(baseRate, markupPercent, isOwnerLabor, rateType);

    const updated = await prisma.catalogItem.update({
      where: { id },
      data: {
        name: body.name?.trim() ?? existing.name,
        department: body.department?.trim() ?? existing.department,
        category: body.category ?? existing.category,
        rateType,
        baseRateCents: Math.round(baseRate * 100),
        markupBps: Math.round(markupPercent * 100),
        billRateCents: Math.round(billRate * 100),
        isOwnerLabor,
        active: body.active !== undefined ? body.active : existing.active,
        sortOrder: body.sortOrder ?? existing.sortOrder,
        description: body.description !== undefined ? (body.description?.trim() || null) : existing.description,
        lowRateCents:
          body.lowRate !== undefined
            ? (body.lowRate == null ? null : Math.round(body.lowRate * 100))
            : existing.lowRateCents,
        highRateCents:
          body.highRate !== undefined
            ? (body.highRate == null ? null : Math.round(body.highRate * 100))
            : existing.highRateCents,
        ...benchmarkCents,
        benchmarkSource:
          body.benchmarkSource !== undefined
            ? normalizeMarketBenchmarkText(body.benchmarkSource)
            : existing.benchmarkSource,
        benchmarkAsOf:
          body.benchmarkAsOf !== undefined
            ? normalizeMarketBenchmarkText(body.benchmarkAsOf)
            : existing.benchmarkAsOf,
        unitLabel: body.unitLabel !== undefined ? (body.unitLabel?.trim() || null) : existing.unitLabel,
        referenceCategory: body.referenceCategory !== undefined ? body.referenceCategory : existing.referenceCategory,
        source: body.source !== undefined ? (body.source?.trim() || null) : existing.source,
      },
    });

    return NextResponse.json(toDonorShape(updated));
  } catch (error) {
    logError({ route: "PUT /api/estimates/catalog/[id]" }, error);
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

    const existing = await prisma.catalogItem.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Catalog item not found" }, { status: 404 });
    }

    await prisma.catalogItem.update({
      where: { id },
      data: { active: false },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/estimates/catalog/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PUT = withTenantRoute(PUT_inner);
export const DELETE = withTenantRoute(DELETE_inner);
