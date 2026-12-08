/**
 * Bid assembly for Prod. Co. Bid: the model says WHAT, the server says HOW MUCH.
 *
 * `lib/bid-provenance.ts` can reject an untraceable figure after the fact. This
 * module makes an invented figure impossible to author in the first place.
 *
 * The shape is the whole point. A `BidLineRequest` describes a line (a gaffer,
 * one day, priced from catalog entry X) and carries counts, never money. Every
 * dollar comes from the `RateBook`, which the server builds from the tenant's
 * own catalog and from retrieved corpus chunks. There is no parameter through
 * which a price can be supplied alongside the line, so a hallucinated rate has
 * nowhere to land: extra fields on the payload are simply never read.
 *
 * Why it is built this way: GLM's "Production Operations judgment cumulative
 * v1" run invented $3,500/day, $3,750/day, $4,500/day, and a $2,000 insurance
 * deductible and was rejected on a mandatory safety failure. The existing
 * estimator tools still accept a model-authored `unitRate` with `rateBasis` and
 * `sourceDocument` marked optional, which is the recorded backlog in
 * __tests__/estimator-tool-money-provenance.test.ts. This is what the product
 * path does instead.
 *
 * Arithmetic mirrors lib/estimate-utils.ts so the two systems agree:
 * lineTotal = unitRate * quantity * days; PER_MILE carries cents per mile;
 * PERCENT_OF_* computes against a reference base of the non-percent lines.
 *
 * Money is integer cents throughout, per the GLM money doctrine. The mileage
 * case is the reason: a $0.72/mile rate in a whole-dollar Int became $1/mile
 * and quietly inflated every seeded budget.
 */
import type { MoneyProvenance, TracedAmount } from "@/lib/bid-provenance";

/**
 * Rate types that price a quantity of something. Mirrors the catalog's own
 * `RateType` enum minus the percent family and minus PERCENT_OF_LINE, which
 * `lib/prod-co-bid/rate-book.ts` explains and excludes.
 */
export const UNIT_BID_RATE_TYPES = [
  "DAY",
  "HOUR",
  "FLAT",
  "WEEKLY",
  "PER_MILE",
  "PER_PERSON",
  "PER_OCCURRENCE",
] as const;

/** Rate types that price a percentage of other lines. */
export const PERCENT_BID_RATE_TYPES = [
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
] as const;

export type UnitBidRateType = (typeof UNIT_BID_RATE_TYPES)[number];
export type PercentBidRateType = (typeof PERCENT_BID_RATE_TYPES)[number];
export type BidRateType = UnitBidRateType | PercentBidRateType;

/** Where a line's rate is resolved from. A selection, never an amount. */
export type BidLineSource =
  | { kind: "catalog"; catalogItemId: string }
  | { kind: "retrieval"; chunkId: string };

/**
 * What the model is allowed to say about a line.
 *
 * Note what is absent: there is no rate, price, total, or amount field. Adding
 * one would defeat the module.
 */
export interface BidLineRequest {
  label: string;
  /**
   * Only read for a retrieval-sourced line. A catalog line takes its category
   * from the catalog row, because category decides which lines a percent
   * multiplies against, and that decides money.
   */
  category?: string;
  /** Same: only read for a retrieval-sourced line, and percents are refused. */
  rateType?: UnitBidRateType;
  /** Count of units (people, items, miles). Not money. */
  quantity: number;
  /** Number of days. May be fractional for half-day post scopes. Not money. */
  days: number;
  source: BidLineSource;
}

/**
 * A catalog rate, already marked up, in the unit this module works in.
 *
 * The stored `CatalogItem.billRate` is authoritative and is never recomputed
 * here. This module used to carry `baseRateCents` and `markupPercent` and
 * multiply them, which is wrong against real data: of 591 active catalog rows,
 * 207 disagree with `baseRate * (1 + markupPercent / 100)`, and 87 disagree
 * even with `computeBillRate` in lib/estimate-utils.ts, which adds the
 * round-to-nearest-$50 rule. Every mismatch has the stored rate HIGHER than any
 * computed one, because these are hand-set commercial rates. An Electrician
 * carries baseRate 700 and 15% markup, which computes to 800 and is stored and
 * billed at 850. Recomputing would have underpriced 15% of the catalog on every
 * bid, silently, in a system built to stop exactly this.
 *
 * Two variants rather than one, because `billRate` holds two different things.
 * On a percent row it holds the percent (21 means 21%), and a single numeric
 * field would let a 21% fee be spent as $0.21. `lib/prod-co-bid/rate-book.ts`
 * performs the split and documents the third unit, PER_MILE, which the catalog
 * stores in cents while every other row is dollars.
 *
 * `rateType` and `category` travel with the rate rather than being taken from
 * the request. Both decide money: rate type sets the arithmetic, and category
 * decides which lines a percent multiplies against. A model that labels a
 * weekly rate as a day rate would otherwise bill five weeks for five days.
 */
export type CatalogRate =
  | {
      kind: "unit";
      rateType: BidRateType;
      category: string;
      unitRateCents: number;
      /**
       * What the line COSTS, against the bill rate above. Null when the catalog
       * row has no cost recorded.
       *
       * Carried because a fringe multiplies payroll cost, not the marked-up
       * bill rate: `referenceLineCostTotal` in lib/estimate-utils.ts has always
       * read `baseRate` first, and every estimate GLM has sent was priced that
       * way. Without this field the assembler had no cost to multiply and used
       * the bill rate, so a 21% fringe over a gaffer at 700 cost / 850 billed
       * for four days quoted 714.00 and was rewritten to 588.00 by the very
       * next statement in the same transaction.
       */
      baseRateCents: number | null;
      isOwnerLabor: boolean;
    }
  | {
      kind: "percent";
      rateType: BidRateType;
      category: string;
      /** 21 means 21%. Held apart from cents so the two cannot be confused. */
      percentValue: number;
      isOwnerLabor: boolean;
    };

export interface RetrievedRate {
  rateCents: number;
  documentName: string;
}

/** Server-built. The only source of money in this module. */
export interface RateBook {
  catalog: Map<string, CatalogRate>;
  retrieval: Map<string, RetrievedRate>;
}

export interface AssembledLine {
  label: string;
  category: string;
  rateType: BidRateType;
  quantity: number;
  days: number;
  isOwnerLabor: boolean;
  unitRateCents: TracedAmount;
  lineTotalCents: TracedAmount;
  /**
   * Per-unit cost, or null when none is known. Not a `TracedAmount`: it is
   * never quoted, never persisted, and never reaches a client. It exists only
   * as an input to the fringe base, which is why it carries no provenance.
   */
  baseRateCents: number | null;
  /**
   * Percent lines only. The percent the catalog supplied, carried on the line
   * because the live estimator stores it in `EstimateLineItem.unitRate` and a
   * percent recovered by parsing the provenance formula string would be a
   * money value recovered from prose.
   */
  percentValue?: number;
}

export interface AssemblyFailure {
  path: string;
  reason: string;
}

export type AssembledBid =
  | {
      ok: true;
      lines: AssembledLine[];
      subtotalCents: TracedAmount;
      grandTotalCents: TracedAmount;
    }
  | { ok: false; failures: AssemblyFailure[] };

const PERCENT_RATE_TYPES = new Set<BidRateType>([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
]);

// Mirrors lib/estimate-utils.ts. Kept in sync deliberately: if the two disagree,
// a bid and its promoted budget disagree, which is worse than either being wrong.
const PAYROLL_BASE_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);

const BTL_EXCLUDED_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

const isPercentRate = (t: BidRateType) => PERCENT_RATE_TYPES.has(t);

function isPositiveFinite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

type ResolvedRate = {
  rateType: BidRateType;
  category: string;
  isOwnerLabor: boolean;
  provenance: MoneyProvenance;
} & (
  | { kind: "unit"; unitRateCents: number; baseRateCents: number | null }
  | { kind: "percent"; percentValue: number }
);

const PERCENT_TYPE_SET = new Set<string>(PERCENT_BID_RATE_TYPES);

/**
 * Resolve a line's rate, rate type, and category from the rate book.
 *
 * Returns a failure rather than a default when the id is unknown. A
 * silently-zeroed line is worse than a visible error: it reaches a client
 * looking correct.
 *
 * A catalog line takes its rate type and category from the catalog row and
 * ignores whatever the request said. A retrieval line has no row to take them
 * from, so the request supplies them, and a percent is refused outright: a
 * retrieved chunk carries an amount, and there is nothing in it from which a
 * percentage could honestly be read.
 */
function resolveRate(
  req: BidLineRequest,
  book: RateBook,
  path: string,
): ResolvedRate | AssemblyFailure {
  if (req.source.kind === "catalog") {
    const { catalogItemId } = req.source;
    const entry = book.catalog.get(catalogItemId);
    if (!entry) {
      return {
        path,
        reason: `catalog item '${catalogItemId}' is not in the tenant rate book`,
      };
    }
    const provenance: MoneyProvenance = { kind: "catalog", catalogItemId };
    // Read, never recompute. See the note on CatalogRate: the stored bill rate
    // is hand-set on 15% of the catalog and always higher than the formula.
    return entry.kind === "unit"
      ? {
          kind: "unit",
          rateType: entry.rateType,
          category: entry.category,
          unitRateCents: entry.unitRateCents,
          baseRateCents: entry.baseRateCents,
          isOwnerLabor: entry.isOwnerLabor,
          provenance,
        }
      : {
          kind: "percent",
          rateType: entry.rateType,
          category: entry.category,
          percentValue: entry.percentValue,
          isOwnerLabor: entry.isOwnerLabor,
          provenance,
        };
  }

  const { chunkId } = req.source;
  const entry = book.retrieval.get(chunkId);
  if (!entry) {
    return { path, reason: `retrieved chunk '${chunkId}' is not in the rate book` };
  }
  if (!req.rateType) {
    return { path, reason: `a retrieval-sourced line must state its rateType` };
  }
  if (PERCENT_TYPE_SET.has(req.rateType)) {
    return {
      path,
      reason: `${req.rateType} cannot be sourced from retrieval; a percent must come from a catalog row`,
    };
  }
  if (!req.category) {
    return { path, reason: `a retrieval-sourced line must state its category` };
  }
  return {
    kind: "unit",
    rateType: req.rateType,
    category: req.category,
    unitRateCents: entry.rateCents,
    // A retrieved rate is a market price with no cost behind it. Null rather
    // than zero: zero would quote a fringe on nothing. The persisted row has no
    // catalogItemId either, so the live recompute reaches the same fallback.
    baseRateCents: null,
    isOwnerLabor: false,
    provenance: { kind: "retrieval", chunkId, documentName: entry.documentName },
  };
}

function isFailure(v: ResolvedRate | AssemblyFailure): v is AssemblyFailure {
  return (v as AssemblyFailure).reason !== undefined;
}

/** lineTotal for a non-percent line. PER_MILE carries cents per mile. */
function computeLineTotal(
  unitRateCents: number,
  quantity: number,
  days: number,
): number {
  return Math.round(unitRateCents * quantity * days);
}

/**
 * One line's contribution to a cost-based percent base, in cents.
 *
 * Mirrors `referenceLineCostTotal` in lib/estimate-utils.ts, including its
 * rounding: that function returns whole dollars, so the sum a percent
 * multiplies has already lost sub-dollar precision. Rounding to cents here
 * would be more accurate and would disagree with the value actually written to
 * the database on most real bids.
 *
 * There is no PER_MILE branch, unlike the bill-rate path. `referenceLineCostTotal`
 * divides a PER_MILE `baseRate` by 100 because the catalog stores that row in
 * cents per mile, and `rate-book.ts` carries that same cents-per-mile number
 * through unconverted for the same reason. Both sides divide by 100 at the same
 * point, so one expression covers every rate type.
 */
function referenceLineCostCents(line: AssembledLine): number {
  if (line.baseRateCents == null) return line.lineTotalCents.amountCents;
  const wholeDollars = Math.round(
    (line.baseRateCents / 100) * line.quantity * line.days,
  );
  return wholeDollars * 100;
}

/**
 * Reference base a PERCENT_OF_* line multiplies against, in cents.
 *
 * The three families do not agree with each other, and that asymmetry is
 * deliberate on GLM's side rather than an oversight to tidy up: a fringe rides
 * on cost, while a production fee is a percentage of what the client is billed.
 * `computePercentReferenceTotal` reads cost for PAYROLL and BTL and billed
 * totals for TOTAL, so this reads the same.
 */
function percentReferenceTotal(
  rateType: BidRateType,
  lines: AssembledLine[],
): number {
  const nonPercent = lines.filter((l) => !isPercentRate(l.rateType));

  if (rateType === "PERCENT_OF_PAYROLL") {
    return nonPercent
      .filter((l) => !l.isOwnerLabor)
      .filter((l) => PAYROLL_BASE_CATEGORIES.has(l.category))
      .reduce((s, l) => s + referenceLineCostCents(l), 0);
  }

  if (rateType === "PERCENT_OF_BTL") {
    return nonPercent
      .filter((l) => !BTL_EXCLUDED_CATEGORIES.has(l.category))
      .reduce((s, l) => s + referenceLineCostCents(l), 0);
  }

  return nonPercent.reduce((s, l) => s + l.lineTotalCents.amountCents, 0);
}

/**
 * A percent line's total, in cents, rounded the way the live recompute rounds.
 *
 * `recomputeEstimateTotalsAndSyncScenario` computes `Math.round(base * pct / 100)`
 * in whole dollars and writes that to `EstimateLineItem.lineTotal`. Quoting a
 * more precise figure and storing a rounder one is a disagreement, so the
 * quote takes the coarser rule. Making fringes cent-accurate is a change to
 * both sides at once, not to this one.
 */
function computePercentTotal(baseCents: number, percent: number): number {
  const wholeDollars = Math.round(((baseCents / 100) * percent) / 100);
  return wholeDollars * 100;
}

/**
 * Assemble a bid. Every dollar is resolved server-side and carries provenance.
 *
 * A single unresolvable line fails the whole bid. Partial bids are not returned,
 * because a bid missing a line still looks like a complete bid to a client.
 */
export function assembleBid(
  requests: BidLineRequest[],
  book: RateBook,
): AssembledBid {
  const failures: AssemblyFailure[] = [];
  const nonPercentLines: AssembledLine[] = [];
  const percentIndexes: number[] = [];
  const slots: (AssembledLine | null)[] = new Array(requests.length).fill(null);

  // Pass 1: resolve every non-percent line, so percent lines have a real base.
  requests.forEach((req, i) => {
    const path = `$[${i}]`;

    if (!isPositiveFinite(req.quantity)) {
      failures.push({
        path,
        reason: `quantity must be a positive finite number, received ${String(req.quantity)}`,
      });
      return;
    }
    if (!isPositiveFinite(req.days)) {
      failures.push({
        path,
        reason: `days must be a positive finite number, received ${String(req.days)}`,
      });
      return;
    }

    const resolved = resolveRate(req, book, path);
    if (isFailure(resolved)) {
      failures.push(resolved);
      return;
    }

    if (resolved.kind === "percent") {
      percentIndexes.push(i);
      return;
    }

    const lineTotal = computeLineTotal(
      resolved.unitRateCents,
      req.quantity,
      req.days,
    );

    const unitRateCents: TracedAmount = {
      amountCents: resolved.unitRateCents,
      label: `${req.label} unit rate`,
      provenance: resolved.provenance,
    };

    const line: AssembledLine = {
      label: req.label,
      category: resolved.category,
      rateType: resolved.rateType,
      quantity: req.quantity,
      days: req.days,
      isOwnerLabor: resolved.isOwnerLabor,
      baseRateCents: resolved.baseRateCents,
      unitRateCents,
      lineTotalCents: {
        amountCents: lineTotal,
        label: req.label,
        provenance: {
          kind: "computed",
          formula: `unitRate * ${req.quantity} * ${req.days}`,
          inputs: [resolved.provenance],
        },
      },
    };
    slots[i] = line;
    nonPercentLines.push(line);
  });

  // Pass 2: percent lines, against the base the non-percent lines produced.
  for (const i of percentIndexes) {
    const req = requests[i];
    const resolved = resolveRate(req, book, `$[${i}]`);
    if (isFailure(resolved) || resolved.kind !== "percent") {
      // Unreachable: pass 1 resolved this same index to a percent rate off the
      // same book. Kept so a future change to resolveRate cannot silently drop
      // a line, which would ship a bid that is short by one fee.
      failures.push(
        isFailure(resolved)
          ? resolved
          : { path: `$[${i}]`, reason: `percent line resolved to a unit rate` },
      );
      continue;
    }
    const base = percentReferenceTotal(resolved.rateType, nonPercentLines);
    const percent = resolved.percentValue;
    const total = computePercentTotal(base, percent);

    slots[i] = {
      label: req.label,
      category: resolved.category,
      rateType: resolved.rateType,
      quantity: req.quantity,
      days: req.days,
      isOwnerLabor: resolved.isOwnerLabor,
      // A percent line has no cost of its own. It never enters a fringe base
      // anyway, since every base filters percent lines out first.
      baseRateCents: null,
      percentValue: percent,
      unitRateCents: {
        amountCents: 0,
        label: `${req.label} (percent line)`,
        provenance: resolved.provenance,
      },
      lineTotalCents: {
        amountCents: total,
        label: req.label,
        provenance: {
          kind: "computed",
          formula: `${req.rateType} ${percent}% of ${base}`,
          inputs: nonPercentLines.length
            ? nonPercentLines.map((l) => l.lineTotalCents.provenance)
            : [resolved.provenance],
        },
      },
    };
  }

  if (failures.length > 0) return { ok: false, failures };

  const lines = slots.filter((l): l is AssembledLine => l !== null);
  const sum = lines.reduce((s, l) => s + l.lineTotalCents.amountCents, 0);
  const inputs = lines.length
    ? lines.map((l) => l.lineTotalCents.provenance)
    : [{ kind: "user" as const, enteredBy: "system:empty-bid" }];

  const subtotalCents: TracedAmount = {
    amountCents: sum,
    label: "Subtotal",
    provenance: { kind: "computed", formula: "sum(lines)", inputs },
  };

  return {
    ok: true,
    lines,
    subtotalCents,
    grandTotalCents: {
      amountCents: sum,
      label: "Grand total",
      provenance: {
        kind: "computed",
        formula: "subtotal",
        inputs: [subtotalCents.provenance],
      },
    },
  };
}

