/**
 * The ONE copy of the estimate money rules, shared verbatim by the server
 * write paths and the screens that preview them: line totals, and the bill
 * rate a catalog item charges.
 *
 * This module exists so there is exactly one implementation. Client and server
 * previously each had their own, and they rounded in a different ORDER: the
 * server quantized the rate to cents first and then multiplied, while the
 * client carried full float precision through the multiply and rounded at the
 * end. On a rate like $1.005 over 2 days that is 200 cents versus 201: the
 * producer saw a total the save could never produce. Two implementations that
 * agree today drift tomorrow; one implementation cannot.
 *
 * It deliberately has NO imports. Anything pulled in here (Prisma types, the
 * Prisma client, route helpers) risks dragging server code into the client
 * bundle, which is what would push someone into writing a parallel copy again.
 *
 * The server is the authority on rounding order, and it is correct: a rate of
 * $1.005 is not representable in an integer `*Cents` column, so the rate must
 * be quantized to cents BEFORE it is multiplied. The preview now does the
 * same, which means sub-cent rates are visibly quantized on screen at the
 * moment they are typed rather than silently at save.
 */

/** Rate types whose unitRate is a percentage rather than a money amount. */
export function isPercentRateType(rateType: string): boolean {
  return rateType.startsWith("PERCENT_OF_");
}

/**
 * Why a catalog rate cannot be saved, or null when it can.
 *
 * A catalog row prices every estimate line that uses it, so a $0 day rate is
 * not a harmless typo: every future estimate quotes that role at nothing and
 * nothing on the estimate says why. Money and per-mile rates must be above
 * zero. Percent rates keep their own 0 to 100 rule, which the server checks
 * separately. Markup may be zero (no markup is a normal choice) but never
 * negative, which would quietly bill below cost.
 */
export function catalogRateError(
  rateType: string,
  baseRate: unknown,
  markupPercent: unknown = 0,
): string | null {
  if (typeof baseRate !== "number" || !Number.isFinite(baseRate)) {
    return "Enter the rate as a number.";
  }
  if (!isPercentRateType(rateType) && baseRate <= 0) {
    return "Enter a rate above zero.";
  }
  if (typeof markupPercent !== "number" || !Number.isFinite(markupPercent)) {
    return "Enter the markup as a number.";
  }
  if (markupPercent < 0) {
    return "Markup cannot be below zero.";
  }
  return null;
}

/**
 * Convert a rate in the payload DOLLAR domain to the integer value the
 * `unitRateCents` column holds. This is the single quantization point, and it
 * must run before any multiplication.
 *
 * The column's meaning is per rate type:
 * - PERCENT_OF_*: basis points (a unitRate of 20 means 20% and stores 2000)
 * - PER_MILE: cents-per-mile x 100 (a unitRate of 76 means $0.76/mi -> 7600)
 * - everything else: cents (a unitRate of 1234.56 means $1,234.56 -> 123456)
 */
export function unitRateToCents(unitRate: number): number {
  return Math.round(unitRate * 100);
}

/**
 * The unit a rate type's `unitRate` is denominated in.
 *
 * The three are not interchangeable, which is the whole reason this function
 * exists: `unitRate` means dollars on a DAY line, cents-per-mile on a PER_MILE
 * line, and a bare percent on a PERCENT_OF_* line.
 */
export type RateDomain = "money" | "perMile" | "percent";

export function rateDomain(rateType: string): RateDomain {
  if (isPercentRateType(rateType)) return "percent";
  if (rateType === "PER_MILE") return "perMile";
  return "money";
}

/**
 * Carry a rate across a rate-type change without changing what it means.
 *
 * A producer switching a line between flat, per-day and per-mile must not have
 * the amount silently rescaled underneath them. Reinterpreting the number
 * as-is would turn a $1,200/day rate into $12.00/mile the moment the type
 * changed, because the PER_MILE column holds cents per mile.
 *
 * - Within one domain the rate is untouched.
 * - Money and per-mile convert exactly, x100 and /100.
 * - Percent is not a quantity of money at all, so crossing that boundary
 *   returns 0. Carrying 1200 across would read as 1200%, and quoting a
 *   fabricated number is worse than asking the producer to retype the rate.
 */
export function convertUnitRateForRateType(
  unitRate: number,
  fromRateType: string,
  toRateType: string,
): number {
  const from = rateDomain(fromRateType);
  const to = rateDomain(toRateType);
  if (from === to) return unitRate;
  if (from === "percent" || to === "percent") return 0;
  if (to === "perMile") return Math.round(unitRate * 100);
  return unitRate / 100;
}

/**
 * Compute a line total in integer CENTS from the integer inputs the row holds.
 *
 * `unitRateCents` carries the column convention documented on
 * `unitRateToCents`. `referenceTotalCents` is only read for percent lines.
 */
export function computeLineTotalCents(
  unitRateCents: number,
  quantity: number,
  days: number,
  rateType: string,
  referenceTotalCents?: number,
): number {
  if (isPercentRateType(rateType)) {
    return Math.round(((referenceTotalCents ?? 0) * unitRateCents) / 10_000);
  }
  if (rateType === "PER_MILE") {
    // unitRateCents is cents-per-mile x 100, so /100 recovers cents per mile.
    return Math.round((unitRateCents / 100) * quantity * days);
  }
  return Math.round(unitRateCents * quantity * days);
}

/**
 * Preview helper for surfaces that still hold the donor DOLLAR domain in
 * component state. Quantizes through the same integer path as the server and
 * hands back dollars, so the preview can never disagree with the save.
 */
export function computeLineTotalDollars(
  unitRate: number,
  quantity: number,
  days: number,
  rateType: string,
  referenceTotalDollars = 0,
): number {
  return (
    computeLineTotalCents(
      unitRateToCents(unitRate),
      quantity,
      days,
      rateType,
      Math.round(referenceTotalDollars * 100),
    ) / 100
  );
}

/**
 * The bill rate a catalog item charges, in the DOLLAR domain, from what the
 * line costs and what is added on top.
 *
 * - Percent rate types: the "rate" is a percent, not money, so markup and
 *   rounding are both meaningless. Returned as-is.
 * - Owner labor, or no markup at all: the bill rate IS the base rate.
 * - PER_MILE: rounds up to the next whole cent-per-mile, never to $50. The
 *   column holds cents per mile, so a $50 bucket would be a $50/mile bump.
 * - Everything else: rounds to the NEAREST $50, floored at $50.
 *
 * Two details here are load-bearing and cost a producer real money if edited
 * casually, which is why they are spelled out rather than left to the reader:
 *
 * The $50 bucket rounds to the nearest, not up. This is the rule every
 * `billRateCents` in the database was written with, and the rule the catalog
 * screen prints for the producer in `CATALOG_FIELD_HELP.markupPercent`.
 * Rounding up instead would quote $1,050 on a $1,000 base at 1% markup, a
 * $40 overcharge on a $10 markup, and would disagree with every rate already
 * saved.
 *
 * The zero-markup short-circuit runs BEFORE the bucket, so a $30 rate carrying
 * no markup bills at $30. Without it the $50 floor would silently raise an
 * unmarked-up rate by $20, which is the one case where a producer is entitled
 * to see their own number come back unchanged.
 */
export function computeBillRate(
  baseRate: number,
  markupPercent: number,
  isOwnerLabor: boolean,
  rateType: string,
): number {
  if (isPercentRateType(rateType)) return baseRate;
  if (isOwnerLabor || markupPercent === 0) return baseRate;
  const raw = baseRate * (1 + markupPercent / 100);
  if (rateType === "PER_MILE") return Math.ceil(raw);
  return Math.max(50, Math.round(raw / 50) * 50);
}
