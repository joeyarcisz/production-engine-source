import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { computeBillRate, validatePercentUnitRate } from "@/lib/estimate-utils";
import { catalogRateError } from "@/lib/estimate-line-math";
import {
  normalizeMarketBenchmarkText,
  validateMarketBenchmarkMetadata,
  validateMarketBenchmarkRanges,
} from "@/lib/catalog-market-benchmarks";
import { dollarsToCents } from "@/lib/money";
import { logError } from "@/lib/logger";
import { buildAdminInventoryWhere } from "@/lib/admin-inventory-scope";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import type { CatalogCategory, CatalogItem, RateType } from "@prisma/client";

// PE seam: DB money columns are integer cents / basis points; the donor UI
// payload stays dollars (and whole percents), so reads divide by 100.
function toCatalogDollars(item: CatalogItem) {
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

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { searchParams } = new URL(request.url);
    const includeGear = searchParams.get("includeGear") !== "false";
    const includeExamples = searchParams.get("includeExamples") === "true";

    const items = await prisma.catalogItem.findMany({
      where: {
        active: true,
        ...(includeExamples ? {} : { id: { not: { startsWith: EXAMPLE_ID_PREFIX } } }),
      },
      orderBy: [
        { category: "asc" },
        { department: "asc" },
        { sortOrder: "asc" },
      ],
    });
    const itemsForUi = items.map(toCatalogDollars);

    if (!includeGear) {
      return NextResponse.json(itemsForUi);
    }

    // Planning scope: the producer's own owned gear is still theirs to put on
    // an estimate. Only items with a daily rate can price a line.
    // Skip example gear in pickers for real records.
    const gearItems = await prisma.gearItem.findMany({
      where: { ...buildAdminInventoryWhere({ requirePricedDaily: true }), active: true, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
      orderBy: { name: "asc" },
    });
    const gearAsCatalog = gearItems.map((item) => ({
      id: `gear_${item.id}`,
      name: item.name,
      department: item.category ?? "Gear",
      category: "GEAR" as CatalogCategory,
      rateType: "DAY" as RateType,
      baseRate: (item.dailyRateCents ?? 0) / 100,
      markupPercent: 0,
      billRate: (item.dailyRateCents ?? 0) / 100,
      isOwnerLabor: false,
      active: true,
      description: item.description,
      lowRate: null,
      highRate: null,
      unitLabel: "day",
      referenceCategory: null,
      source: "gear_inventory",
      _source: "gear" as const,
    }));

    return NextResponse.json([...itemsForUi, ...gearAsCatalog]);
  } catch (error) {
    logError({ route: "GET /api/estimates/catalog" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const body = await request.json();

    if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (
      !body.department ||
      typeof body.department !== "string" ||
      !body.department.trim()
    ) {
      return NextResponse.json(
        { error: "Department is required" },
        { status: 400 },
      );
    }
    if (!body.category) {
      return NextResponse.json(
        { error: "Category is required" },
        { status: 400 },
      );
    }
    if (body.baseRate == null || typeof body.baseRate !== "number") {
      return NextResponse.json(
        { error: "Base rate is required" },
        { status: 400 },
      );
    }

    const markupPercent = body.markupPercent ?? 0;
    const isOwnerLabor = body.isOwnerLabor ?? false;
    const rateType: RateType = body.rateType ?? "DAY";
    const rateAmountError = catalogRateError(rateType, body.baseRate, markupPercent);
    if (rateAmountError) {
      return NextResponse.json({ error: rateAmountError }, { status: 400 });
    }
    const percentRateError = validatePercentUnitRate(rateType, body.baseRate);
    if (percentRateError) {
      return NextResponse.json({ error: percentRateError }, { status: 400 });
    }
    const billRate = computeBillRate(
      body.baseRate,
      markupPercent,
      isOwnerLabor,
      rateType,
    );

    // Market benchmarks arrive in dollars like every other rate on this
    // payload. `body` is untyped JSON, so the shape is checked BEFORE the
    // conversion: dollarsToCents throws on a non-finite number and would turn
    // a bad field into a 500 instead of the 400 it deserves.
    const benchmarkDollars = {
      regionalLow: body.regionalLowRate,
      regionalHigh: body.regionalHighRate,
      nationalLow: body.nationalLowRate,
      nationalHigh: body.nationalHighRate,
    };
    for (const [field, value] of Object.entries(benchmarkDollars)) {
      if (value == null) continue;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return NextResponse.json(
          { error: `${field} benchmark rate must be a number` },
          { status: 400 },
        );
      }
    }
    const toCents = (value: number | null | undefined) =>
      value == null ? null : dollarsToCents(value);
    const benchmarkCents = {
      regionalLowRateCents: toCents(benchmarkDollars.regionalLow),
      regionalHighRateCents: toCents(benchmarkDollars.regionalHigh),
      nationalLowRateCents: toCents(benchmarkDollars.nationalLow),
      nationalHighRateCents: toCents(benchmarkDollars.nationalHigh),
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

    const item = await prisma.catalogItem.create({
      data: {
        // PE seam: the tenant scope stamps creates, but the model type
        // requires tenantId explicitly.
        tenantId: requireTenant().tenantId,
        name: body.name.trim(),
        department: body.department.trim(),
        category: body.category as CatalogCategory,
        rateType,
        // PE seam: donor dollars (whole percents for percent rate types)
        // convert to integer cents / basis points exactly once here.
        baseRateCents: Math.round(body.baseRate * 100),
        markupBps: Math.round(markupPercent * 100),
        billRateCents: Math.round(billRate * 100),
        isOwnerLabor,
        sortOrder: body.sortOrder ?? 0,
        description: body.description?.trim() || null,
        lowRateCents:
          body.lowRate == null ? null : Math.round(body.lowRate * 100),
        highRateCents:
          body.highRate == null ? null : Math.round(body.highRate * 100),
        ...benchmarkCents,
        benchmarkSource: normalizeMarketBenchmarkText(body.benchmarkSource),
        benchmarkAsOf: normalizeMarketBenchmarkText(body.benchmarkAsOf),
        unitLabel: body.unitLabel?.trim() || null,
        referenceCategory: body.referenceCategory || null,
        source: body.source?.trim() || null,
      },
    });

    return NextResponse.json(toCatalogDollars(item), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/estimates/catalog" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
