import type { CatalogCategory, RateType } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import { PERCENT_RATE_TYPES } from "@/lib/catalog-constants";
// The line-total and bill-rate math lives in a dependency-free module so the
// preview screens and these write paths run the SAME function instead of two
// that drift. `computeBillRate` is re-exported rather than moved out of this
// module's public surface, so the catalog routes import it from where they
// always did.
export {
  computeBillRate,
  computeLineTotalCents,
  computeLineTotalDollars,
  unitRateToCents,
} from "@/lib/estimate-line-math";
import { computeLineTotalDollars } from "@/lib/estimate-line-math";

const isPercentRate = (rateType: RateType | string): boolean =>
  (PERCENT_RATE_TYPES as string[]).includes(rateType as string);

type PercentReferenceLine = {
  id?: string;
  lineTotalCents: number;
  unitRateCents?: number | null;
  quantity?: number | null;
  days?: number | null;
  baseRateCents?: number | null;
  isOwnerLabor?: boolean | null;
  rateType: RateType | string;
  category?: CatalogCategory | string | null;
  catalogItem?: {
    baseRateCents?: number | null;
    isOwnerLabor?: boolean | null;
  } | null;
};

const PAYROLL_BASE_CATEGORIES = new Set<CatalogCategory | string>([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);

const BTL_EXCLUDED_CATEGORIES = new Set<CatalogCategory | string>([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

function referenceLineCostTotal(line: PercentReferenceLine): number {
  const baseRate = line.baseRateCents ?? line.catalogItem?.baseRateCents ?? null;
  if (baseRate == null) return line.lineTotalCents;

  const quantity = line.quantity ?? 1;
  const days = line.days ?? 1;
  if (line.rateType === "PER_MILE") {
    return Math.round((baseRate / 100) * quantity * days);
  }
  return Math.round(baseRate * quantity * days);
}

export function computePercentReferenceTotal(
  rateType: RateType | string,
  items: PercentReferenceLine[]
): number {
  const nonPercentItems = items.filter((li) => !isPercentRate(li.rateType));

  if (rateType === "PERCENT_OF_PAYROLL") {
    return nonPercentItems
      .filter((li) => !li.isOwnerLabor && !li.catalogItem?.isOwnerLabor)
      .filter((li) => li.category && PAYROLL_BASE_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + referenceLineCostTotal(li), 0);
  }

  if (rateType === "PERCENT_OF_BTL") {
    return nonPercentItems
      .filter((li) => !li.category || !BTL_EXCLUDED_CATEGORIES.has(li.category))
      .reduce((sum, li) => sum + referenceLineCostTotal(li), 0);
  }

  if (rateType === "PERCENT_OF_LINE") {
    return 0;
  }

  return nonPercentItems.reduce((sum, li) => sum + li.lineTotalCents, 0);
}

/**
 * Tx-callback shape derived from the extended Prisma client. Both the
 * top-level `prisma` and the `tx` arg of `prisma.$transaction(...)` share
 * this shape, so the helper accepts either.
 */
type EstimateTxClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

/**
 * Sum the non-percent line items on an estimate.
 * Used as the reference base for any PERCENT_OF_TOTAL / PERCENT_OF_BTL line.
 *
 * Optionally exclude one line id (for the in-flight edit case where the row
 * being saved is itself a non-percent line whose old lineTotal is stale).
 */
export async function getReferenceTotalForPercent(
  client: EstimateTxClient,
  estimateId: string,
  excludeLineItemId?: string,
  rateType: RateType | string = "PERCENT_OF_TOTAL"
): Promise<number> {
  const items = await client.estimateLineItem.findMany({
    where: {
      estimateId,
      ...(excludeLineItemId ? { id: { not: excludeLineItemId } } : {}),
    },
    select: {
      lineTotalCents: true,
      rateType: true,
      category: true,
      unitRateCents: true,
      quantity: true,
      days: true,
      baseRateCents: true,
      isOwnerLabor: true,
      catalogItem: { select: { baseRateCents: true, isOwnerLabor: true } },
    },
  });
  return computePercentReferenceTotal(rateType, items);
}

/**
 * Recompute Estimate.total + propagate to any linked BidScenario.total in a
 * single pass. Performs a two-pass over the line items so that any
 * PERCENT_OF_* line's stored lineTotal is recomputed against the current
 * sum of non-percent lines (otherwise % lines silently rot when the base
 * shifts).
 *
 * Accepts either the full PrismaClient or a Prisma transaction client.
 */
export async function recomputeEstimateTotalsAndSyncScenario(
  client: EstimateTxClient,
  estimateId: string
): Promise<number> {
  const items = await client.estimateLineItem.findMany({
    where: { estimateId },
    select: {
      id: true,
      unitRateCents: true,
      lineTotalCents: true,
      rateType: true,
      category: true,
      quantity: true,
      days: true,
      baseRateCents: true,
      isOwnerLabor: true,
      catalogItem: { select: { baseRateCents: true, isOwnerLabor: true } },
    },
  });

  // Pass 1: base = sum of non-percent lines.
  const baseTotal = computePercentReferenceTotal("PERCENT_OF_TOTAL", items);

  // Pass 2: recompute each percent line's stored lineTotal against the new
  // base so the persisted value matches what % the line is supposed to apply.
  let percentSum = 0;
  for (const li of items) {
    if (!isPercentRate(li.rateType)) continue;
    const referenceTotal = computePercentReferenceTotal(li.rateType, items);
    // PE seam (C2): percent-type lines carry BASIS POINTS in unitRateCents
    // (donor carried a Float percent in the money column); cents * bps /
    // 10000 keeps everything integer.
    const newLineTotal = Math.round((referenceTotal * li.unitRateCents) / 10000);
    percentSum += newLineTotal;
    if (newLineTotal !== li.lineTotalCents) {
      await client.estimateLineItem.update({
        where: { id: li.id },
        data: { lineTotalCents: newLineTotal },
      });
    }
  }

  const totalCents = baseTotal + percentSum;
  await client.estimate.update({
    where: { id: estimateId },
    data: { totalCents },
  });
  // Keep any linked BidScenario in sync so brief comparison views don't drift.
  await client.bidScenario.updateMany({
    where: { estimateId },
    data: { totalCents },
  });
  return totalCents;
}

export function validatePercentUnitRate(
  rateType: RateType | string,
  unitRate: number,
): string | null {
  if (!isPercentRate(rateType)) return null;
  if (!Number.isFinite(unitRate) || !Number.isInteger(unitRate)) {
    return "Percentage rate must be a whole number.";
  }
  if (unitRate < 0 || unitRate > 100) {
    return "Percentage rate must be between 0 and 100.";
  }
  return null;
}

/**
 * Compute line item total in the donor DOLLAR domain.
 *
 * The old `Math.round(...)` here rounded to whole DOLLARS. Every caller then
 * multiplied by 100 to store `lineTotalCents`, so a $1,234.56 flat line was
 * persisted as 123500 cents while `unitRateCents` kept the exact 123456: the
 * row could no longer be derived from the rate printed beside it.
 *
 * This is now a thin dollar-domain wrapper over the shared integer function,
 * so it quantizes the rate to cents before multiplying exactly as the write
 * paths do. Prefer `computeLineTotalCents` on any path that writes the
 * database: it never round-trips through a float dollar at all.
 */
export function computeLineTotal(
  unitRate: number,
  quantity: number,
  days: number,
  rateType: RateType,
  referenceTotal?: number
): number {
  return computeLineTotalDollars(
    unitRate,
    quantity,
    days,
    rateType,
    referenceTotal ?? 0,
  );
}

