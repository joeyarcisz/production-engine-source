/**
 * Build a `RateBook` from the rate catalog. The missing producer for
 * `assembleBid`, which consumes money but has never had anything to consume.
 *
 * Two things make this more than a `findMany` and a `* 100`.
 *
 * **1. The catalog is not scoped by tenant.** `CatalogItem` carries `tenantId`
 * and `lib/prisma.ts` deliberately does not filter on it; the schema comment
 * says so outright. So the extension will happily hand back every tenant's
 * rows, and the filter here has to be explicit and written by hand.
 * `__tests__/tenant-shared-money-models.test.ts` records that decision and what
 * it costs; spec item 7 is the open question about changing it.
 *
 * **2. `billRate` is not one unit.** Measured against prod on 2026-08-01,
 * across 591 active rows:
 *
 *   - 561 rows (DAY, HOUR, FLAT, PER_PERSON, PER_OCCURRENCE) hold DOLLARS.
 *   - 1 row holds CENTS: `Mileage (IRS 2026)`, `billRate = 72`, `unitLabel =
 *     "cents/mile"`. `formatRate` in lib/catalog-constants.ts divides PER_MILE
 *     by 100, and `computeLineTotal` in lib/estimate-utils.ts does too, so this
 *     is the live system's own reading, not an inference.
 *   - 22 rows hold a PERCENT: the PERCENT_OF_* family, where `billRate = 21`
 *     means DGA P&H at 21%, not $21.
 *
 * A uniform `billRate * 100` therefore bills mileage at $72.00/mile instead of
 * $0.72, a 100x error on the exact field that caused the original whole-dollar
 * incident. This module is the only place that conversion happens, and it
 * branches on rate type.
 */
import type { CatalogCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import { CATEGORY_LABELS, formatRate } from "@/lib/catalog-constants";
import type { CatalogRate, RateBook, RetrievedRate } from "./bid-assembly";
import {
  PERCENT_BID_RATE_TYPES,
  UNIT_BID_RATE_TYPES,
  type BidRateType,
} from "./bid-assembly";

/** The catalog columns a rate is built from. Narrow on purpose. */
export interface CatalogRowInput {
  id: string;
  name: string;
  category: string;
  rateType: string;
  billRateCents: number;
  /** What the row costs. Nullable in the schema, and genuinely null on many rows. */
  baseRateCents: number | null;
  isOwnerLabor: boolean;
}

export interface SkippedCatalogRow {
  id: string;
  name: string;
  rateType: string;
  reason: string;
}

export type CatalogRateResult =
  | { ok: true; rate: CatalogRate }
  | { ok: false; reason: string };

const UNIT_TYPES = new Set<string>(UNIT_BID_RATE_TYPES);
const PERCENT_TYPES = new Set<string>(PERCENT_BID_RATE_TYPES);

/**
 * PERCENT_OF_LINE is a real catalog rate type (8 active rows: union P&H,
 * sub-rental markup, rush fee) that this assembly layer cannot price. It
 * multiplies against one named sibling line rather than a category base, and
 * `computePercentReferenceTotal` in lib/estimate-utils.ts returns 0 for it,
 * which means the live system resolves it somewhere else entirely.
 *
 * Skipping it is the honest option. Admitting it to the book would let a bid
 * quote IATSE P&H at 40% of zero and look complete while doing it.
 */
const UNPRICEABLE_RATE_TYPES = new Set<string>(["PERCENT_OF_LINE"]);

/**
 * Convert one catalog row into a rate, or say why it cannot be one.
 *
 * Pure and exported so the unit branches can be tested against real rows
 * without a database.
 */
export function toCatalogRate(row: CatalogRowInput): CatalogRateResult {
  if (UNPRICEABLE_RATE_TYPES.has(row.rateType)) {
    return {
      ok: false,
      reason: `${row.rateType} prices against a single sibling line, which this assembly layer does not model`,
    };
  }

  if (!Number.isFinite(row.billRateCents)) {
    return { ok: false, reason: `billRate is not a finite number` };
  }

  if (PERCENT_TYPES.has(row.rateType)) {
    // billRate holds the percent itself. 21 means 21%, and multiplying it by
    // 100 would turn a fee into a rate.
    const percentValue = row.billRateCents / 100;
    if (percentValue < 0 || percentValue > 100) {
      return {
        ok: false,
        reason: `percent rate ${percentValue} is outside 0 to 100`,
      };
    }
    return {
      ok: true,
      rate: {
        kind: "percent",
        rateType: row.rateType as BidRateType,
        category: row.category,
        percentValue,
        isOwnerLabor: row.isOwnerLabor,
      },
    };
  }

  if (!UNIT_TYPES.has(row.rateType)) {
    return { ok: false, reason: `unrecognized rate type` };
  }

  if (row.billRateCents <= 0) {
    return { ok: false, reason: `billRate ${row.billRateCents} is not positive` };
  }

  // The one asymmetry in the catalog. PER_MILE is stored in cents already, so
  // it is rounded rather than scaled; everything else is dollars.
  const unitRateCents =
    row.rateType === "PER_MILE"
      ? Math.round(row.billRateCents / 100)
      : Math.round(row.billRateCents);

  if (unitRateCents <= 0) {
    return {
      ok: false,
      reason: `billRate ${row.billRateCents} rounds to ${unitRateCents} cents`,
    };
  }

  return {
    ok: true,
    rate: {
      kind: "unit",
      rateType: row.rateType as BidRateType,
      category: row.category,
      unitRateCents,
      baseRateCents: toBaseRateCents(row),
      isOwnerLabor: row.isOwnerLabor,
    },
  };
}

/**
 * The row's cost, in the same units as `unitRateCents`, or null if it has none.
 *
 * Cost, unlike bill rate, is allowed to be absent: `CatalogItem.baseRate` is
 * nullable and plenty of rows are pass-through items GLM does not pay for. Null
 * means "no cost known", and the fringe base falls back to the billed figure,
 * which is what the live recompute does when the join returns no `baseRate`.
 *
 * Zero and negative are treated as absent too. A zero cost would quote a fringe
 * of nothing, which reads as a correct $0 line rather than a missing input.
 *
 * PER_MILE keeps the same cents-per-mile asymmetry as the bill side, because
 * both columns on that row are stored in cents.
 */
function toBaseRateCents(row: CatalogRowInput): number | null {
  const base = row.baseRateCents;
  if (base == null || !Number.isFinite(base) || base <= 0) return null;
  const cents =
    row.rateType === "PER_MILE" ? Math.round(base / 100) : Math.round(base);
  return cents > 0 ? cents : null;
}

/** One priceable row, as the builder UI needs to show it. Carries no number. */
export interface RateBookEntry {
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
  rateType: BidRateType;
  isPercent: boolean;
  /** Preformatted. See `toEntry` for why this is a string. */
  display: string;
}

export interface LoadedRateBook {
  book: RateBook;
  skipped: SkippedCatalogRow[];
  /** Sorted by category then name, so the picker needs no ordering logic. */
  entries: RateBookEntry[];
}

/**
 * Read the rows this tenant is allowed to price from, and convert them.
 *
 * The `tenantId` filter is written out rather than left to the Prisma
 * extension, which does not scope this model. A tenant's private rate book is
 * authoritative for that tenant and never falls back to another company's
 * rows.
 */
export async function loadRateBook(
  tenantId: string,
  retrieval: Map<string, RetrievedRate> = new Map(),
): Promise<LoadedRateBook> {
  const rows = await prisma.catalogItem.findMany({
    where: {
      active: true,
      tenantId,
      // Example rates are fictional and never price a real bid.
      id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
    },
    select: {
      id: true,
      name: true,
      category: true,
      rateType: true,
      billRateCents: true,
      // Loaded but never quoted. It is the base a fringe multiplies, and
      // omitting it was worth $126 on a two-line bid.
      baseRateCents: true,
      isOwnerLabor: true,
    },
  });

  const catalog = new Map<string, CatalogRate>();
  const skipped: SkippedCatalogRow[] = [];
  const entries: RateBookEntry[] = [];

  for (const row of rows) {
    const result = toCatalogRate(row);
    if (result.ok) {
      catalog.set(row.id, result.rate);
      entries.push(toEntry(row, result.rate));
    } else {
      skipped.push({
        id: row.id,
        name: row.name,
        rateType: row.rateType,
        reason: result.reason,
      });
    }
  }

  entries.sort(
    (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
  );

  return { book: { catalog, retrieval }, skipped, entries };
}

/**
 * The picker's view of one row: enough to choose it, nothing to price with.
 *
 * `display` is a formatted string rather than a number on purpose. The builder
 * shows a producer what a row costs so they can decide; it must not hand the
 * browser a figure that could be posted back and believed. `$850/day` cannot be
 * mistaken for an input.
 */
function toEntry(row: CatalogRowInput, rate: CatalogRate): RateBookEntry {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    categoryLabel:
      CATEGORY_LABELS[row.category as CatalogCategory] ?? row.category,
    rateType: rate.rateType,
    isPercent: rate.kind === "percent",
    // formatRate is the catalog's own formatter and already branches on all
    // three units: dollars, cents per mile, and a bare percent. A second
    // formatter here is how the units drift apart again.
    display: formatRate(row.billRateCents / 100, row.rateType),
  };
}
