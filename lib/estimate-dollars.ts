/**
 * PE seam: read-boundary serializers for the estimate admin routes.
 *
 * DB rows store integer CENTS (unitRateCents / lineTotalCents / baseRateCents,
 * markupBps basis points, Estimate.totalCents); the donor UI payload domain is
 * DOLLARS (unitRate / lineTotal / baseRate, markupPercent, total). The write
 * paths convert once with Math.round(x * 100), so reads divide by 100 exactly
 * once here, the exact inverse. See app/api/estimates/public/[token]/route.ts
 * and toCatalogDollars in app/api/estimates/catalog/route.ts for the sibling
 * conversions.
 */

/** Estimate row → donor shape: total in dollars. */
export function toEstimateDollars<T extends { totalCents: number }>(estimate: T) {
  return { ...estimate, total: estimate.totalCents / 100 };
}

type LineItemCentsRow = {
  unitRateCents: number;
  lineTotalCents: number;
  baseRateCents: number | null;
  markupBps: number | null;
  catalogItem?: { baseRateCents: number; markupBps: number } | null;
};

/**
 * Line-item row → donor shape. The write path stores Math.round(unitRate*100)
 * for EVERY rate type, so /100 is the uniform inverse: normal lines recover
 * dollars, PERCENT_* lines recover the percent number (bps / 100), and
 * PER_MILE recovers the donor cents-per-mile figure. lineTotal is always
 * dollars; markupPercent = markupBps / 100; nested catalogItem rates follow
 * the toCatalogDollars pattern.
 */
export function toLineItemDollars<T extends LineItemCentsRow>(li: T) {
  return {
    ...li,
    unitRate: li.unitRateCents / 100,
    lineTotal: li.lineTotalCents / 100,
    baseRate: li.baseRateCents != null ? li.baseRateCents / 100 : null,
    markupPercent: li.markupBps != null ? li.markupBps / 100 : null,
    catalogItem: li.catalogItem
      ? {
          ...li.catalogItem,
          baseRate: li.catalogItem.baseRateCents / 100,
          markupPercent: li.catalogItem.markupBps / 100,
        }
      : (li.catalogItem ?? null),
  };
}
