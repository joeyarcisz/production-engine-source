import type { RateType } from "@prisma/client";
import { RATE_TYPE_LABELS } from "@/lib/catalog-constants";

/**
 * What the market charges, next to what this workspace charges.
 *
 * A catalog item already carries the workspace's own low and high. These are
 * the outside numbers: what the same line goes for regionally and nationally,
 * and where that figure came from. A producer defending a rate to a client, or
 * deciding whether they are leaving money on the table, is comparing against
 * something; without this they are comparing against memory.
 *
 * ── PE seam ──
 * The donor labels its regional band "DFW" because it has one market. A
 * workspace in Chicago benchmarks against Chicago, so the band is "Regional"
 * and means the workspace's own market, same rule as lib/people-locality.ts
 * and lib/deal-memo-rights.ts.
 *
 * ── Units ──
 * Integer cents, or basis points on a PERCENT_OF_* item, matching every other
 * rate column on CatalogItem. `formatMarketRateRange` is the only place that
 * divides, and it is a display function.
 */

export type MarketBenchmarkRanges = {
  regionalLowRateCents?: number | null;
  regionalHighRateCents?: number | null;
  nationalLowRateCents?: number | null;
  nationalHighRateCents?: number | null;
};

export type MarketBenchmarkMetadata = {
  benchmarkSource?: unknown;
  benchmarkAsOf?: unknown;
};

/**
 * A band is both numbers or neither.
 *
 * Half a band is the failure this guards: a low with no high renders as an open
 * range, which reads to a producer as "the market pays at least this" when the
 * truth is that nobody filled in the other half.
 */
function validateRange(
  label: "Regional" | "National",
  low: number | null | undefined,
  high: number | null | undefined,
): string | null {
  const lowAbsent = low == null;
  const highAbsent = high == null;

  if (lowAbsent && highAbsent) return null;
  if (lowAbsent || highAbsent) {
    return `${label} benchmark requires both low and high rates`;
  }
  if (
    typeof low !== "number" ||
    typeof high !== "number" ||
    !Number.isFinite(low) ||
    !Number.isFinite(high)
  ) {
    return `${label} benchmark rates must be finite numbers`;
  }
  if (!Number.isInteger(low) || !Number.isInteger(high)) {
    return `${label} benchmark rates must be whole cents`;
  }
  if (low < 0 || high < 0) {
    return `${label} benchmark rates must be non-negative`;
  }
  if (low > high) {
    return `${label} benchmark low rate cannot exceed high rate`;
  }

  return null;
}

export function validateMarketBenchmarkRanges(
  ranges: MarketBenchmarkRanges,
): string | null {
  return (
    validateRange(
      "Regional",
      ranges.regionalLowRateCents,
      ranges.regionalHighRateCents,
    ) ??
    validateRange(
      "National",
      ranges.nationalLowRateCents,
      ranges.nationalHighRateCents,
    )
  );
}

export function validateMarketBenchmarkMetadata(
  metadata: MarketBenchmarkMetadata,
): string | null {
  if (
    metadata.benchmarkSource !== undefined &&
    metadata.benchmarkSource !== null &&
    typeof metadata.benchmarkSource !== "string"
  ) {
    return "Benchmark source must be a string or null";
  }
  if (
    metadata.benchmarkAsOf !== undefined &&
    metadata.benchmarkAsOf !== null &&
    typeof metadata.benchmarkAsOf !== "string"
  ) {
    return "Benchmark as-of must be a string or null";
  }

  return null;
}

/** Trimmed text, or null. An empty string is not a source. */
export function normalizeMarketBenchmarkText(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/**
 * A benchmark band as a producer reads it.
 *
 * Three shapes, because the underlying integer means three different things:
 * a per-mile rate is small enough to want its cents, a percent item stores
 * basis points and prints as a percentage, and everything else is dollars. A
 * band whose ends are equal prints once rather than as "$500-$500".
 */
export function formatMarketRateRange(
  lowCents: number,
  highCents: number,
  rateType: RateType | string,
  unitLabel?: string | null,
): string {
  const suffix = unitLabel || RATE_TYPE_LABELS[rateType as RateType] || "";

  if (rateType === "PER_MILE") {
    const lowValue = `$${(lowCents / 100).toFixed(2)}`;
    const highValue = `$${(highCents / 100).toFixed(2)}`;
    return lowCents === highCents ? `${lowValue}/mi` : `${lowValue}-${highValue}/mi`;
  }

  if (typeof rateType === "string" && rateType.startsWith("PERCENT_OF_")) {
    // Basis points on these items, so 250 is 2.5%.
    const lowValue = `${formatNumber(lowCents / 100)}%`;
    const highValue = `${formatNumber(highCents / 100)}%`;
    const percentContext = suffix.replace(/^%\s*/, "");
    const contextSuffix = percentContext ? ` ${percentContext}` : "";
    return lowCents === highCents
      ? `${lowValue}${contextSuffix}`
      : `${lowValue}-${highValue}${contextSuffix}`;
  }

  const lowValue = `$${formatNumber(lowCents / 100)}`;
  const highValue = `$${formatNumber(highCents / 100)}`;
  return lowCents === highCents
    ? `${lowValue}${suffix}`
    : `${lowValue}-${highValue}${suffix}`;
}
