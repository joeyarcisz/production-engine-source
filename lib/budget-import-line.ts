/**
 * Estimate line -> budget line conversion for "Import from Estimate".
 *
 * Two conventions differ across this seam and both used to be copied verbatim,
 * which is where the 100x mileage error and the vanishing percent lines came
 * from:
 *
 *  1. PER_MILE. EstimateLineItem.unitRateCents stores cents-per-mile x 100
 *     ($0.72/mi -> 7200, see lib/line-item.ts). BudgetLineItem.unitRateCents is
 *     plain cents, so it wants 72. Divide by 100 exactly here, the same
 *     conversion lib/estimate-budget.ts already does on the sibling seed path.
 *
 *  2. PERCENT_OF_*. Those rows carry BASIS POINTS in unitRateCents (2000 = 20%,
 *     see lib/estimate-utils.ts) and the resolved dollar amount in
 *     lineTotalCents. BudgetLineItem has no percentBps column and its math is
 *     unitRateCents x quantity x days, so a verbatim copy turned "20% of total"
 *     into a $20.00 line. We resolve the percent at import time instead: the
 *     line becomes a FLAT line worth exactly lineTotalCents, and the original
 *     percentage is preserved in the description so the producer can see where
 *     the number came from.
 */

import type { RateType } from "@prisma/client";

const PERCENT_RATE_TYPES = new Set<RateType>([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
  "PERCENT_OF_LINE",
]);

export type EstimateLineForImport = {
  name: string;
  rateType: RateType;
  /** Cents, or cents-per-mile x100 (PER_MILE), or basis points (PERCENT_*). */
  unitRateCents: number;
  quantity: number;
  days: number;
  /** Resolved cents for this line, including resolved percent lines. */
  lineTotalCents: number;
};

export type BudgetLineImportFields = {
  description: string;
  unitRateCents: number;
  rateType: RateType;
  quantity: number;
  days: number;
};

/** Renders basis points for the description label: 2000 -> "20%", 750 -> "7.5%". */
function bpsLabel(bps: number): string {
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent.toFixed(0) : String(percent)}%`;
}

export function budgetLineFromEstimateLine(
  item: EstimateLineForImport,
): BudgetLineImportFields {
  if (PERCENT_RATE_TYPES.has(item.rateType)) {
    return {
      // Keep the percentage visible even though the stored row is now flat.
      description: `${item.name} (${bpsLabel(item.unitRateCents)})`,
      unitRateCents: item.lineTotalCents,
      rateType: "FLAT",
      quantity: 1,
      days: 1,
    };
  }

  if (item.rateType === "PER_MILE") {
    return {
      description: item.name,
      unitRateCents: Math.round(item.unitRateCents / 100),
      rateType: item.rateType,
      quantity: item.quantity,
      days: item.days,
    };
  }

  return {
    description: item.name,
    unitRateCents: item.unitRateCents,
    rateType: item.rateType,
    quantity: item.quantity,
    days: item.days,
  };
}

export type BudgetLineMoneyFields = {
  unitRateCents: number;
  percentBps: number | null;
  estimateCents: number;
};

/**
 * The same seam for the OTHER budget table. BudgetLine (unlike BudgetLineItem)
 * HAS a percentBps column, so here we carry the basis points properly instead
 * of flattening, matching what lib/approvals.ts already writes for an approved
 * estimate: percent rows hold 0 in unitRateCents, the bps in percentBps, and
 * the resolved money in estimateCents.
 */
export function budgetLineMoneyFromEstimateLine(
  item: EstimateLineForImport,
): BudgetLineMoneyFields {
  if (PERCENT_RATE_TYPES.has(item.rateType)) {
    return {
      unitRateCents: 0,
      percentBps: item.unitRateCents,
      estimateCents: item.lineTotalCents,
    };
  }

  return {
    unitRateCents:
      item.rateType === "PER_MILE"
        ? Math.round(item.unitRateCents / 100)
        : item.unitRateCents,
    percentBps: null,
    estimateCents: item.lineTotalCents,
  };
}
