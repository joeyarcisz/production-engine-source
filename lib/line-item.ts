/**
 * Shared LineItem schema + server-side money math (WS0).
 *
 * ONE schema serves both sides: the AI tool's generated output
 * (lib/estimator-tools.ts imports generatedLineItemSchema so the shapes can
 * never drift) and persistence/budget seeding (NormalizedLineItem).
 *
 * Money conventions at this boundary (the audit's §6 conversion-debt trap):
 *  - Generated unitRate/lineTotal are WHOLE DOLLARS for DAY/HOUR/FLAT.
 *  - PER_MILE is the exception: generated unitRate is CENTS per mile
 *    (lineTotal still dollars).
 *  - PERCENT_* carry the percent number in unitRate (25 = 25%) with
 *    lineTotal 0, "the server recomputes against the final matching base"
 *    (the tool contract). That recomputation is computeScenarioTotals.
 *  - Normalized values are integer CENTS and integer BASIS POINTS. Always.
 *  - Generated totals are recomputed server-side; model math never becomes
 *    financial truth (drift > $1 is surfaced as a warning).
 */
import { z } from "zod";
import { dollarsToCents, mulCents, applyBps, assertCents, sumCents, formatCents } from "./money";

export const LINE_ITEM_CATEGORIES = [
  // AICP-aligned buckets. Use the most specific match, not POST as a
  // catch-all. Items in POST are the legacy bucket and admin views
  // group everything under one heading.
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "LOCATION",
  "TRAVEL",
  "TALENT",
  "MATERIALS",
  "STUDIO",
  "ART_DEPARTMENT",
  "GEAR",
  "VEHICLE",
  "CATERING",
  "SAFETY",
  "EDITORIAL",
  "VFX",
  "AUDIO_POST",
  "COLOR",
  "GRAPHICS",
  "MUSIC",
  "RIGHTS",
  "DATA_SERVICES",
  "DELIVERABLES",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
  // POST is the legacy catch-all. Allowed for back-compat but the prompt
  // instructs the model to prefer the specific buckets above.
  "POST",
] as const;

export const RATE_TYPES = [
  "DAY",
  "HOUR",
  "FLAT",
  "PER_MILE",
  // Percentage rate types carry the percent value in unitRate and
  // pass lineTotal=0. The server recomputes the dollar value against
  // the correct base.
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
] as const;

export type LineItemCategory = (typeof LINE_ITEM_CATEGORIES)[number];
export type RateType = (typeof RATE_TYPES)[number];

/** The two multiplier fields a fractional day can be folded across. */
export interface EstimateLineDays {
  quantity: number;
  days: number;
}

/**
 * Folds a fractional `days` into `quantity`.
 *
 * A half-day color pass, mix, or graphics beat is a real production scope and
 * the model reaches for it, but every storage and validation layer under this
 * one is whole-days: EstimateLineItem.days is an Int column, and
 * positiveDaysField (lib/money-fields.ts) rejects a fraction on every HTTP
 * write path with "Days must be a whole number". Quantity is a Float on both
 * the column and NormalizedLineItem, so the fraction has a lossless home
 * there: unitRate * quantity * days is unchanged to the cent.
 *
 * Rounding instead would be wrong in both directions: 0.5 up doubles the
 * line, 0.5 down deletes it.
 *
 * Applied as a schema transform (see generatedLineItemSchema) so the fold
 * happens once, at the tool boundary. Every consumer, the server normalizer,
 * the Scope Engine's direct read of toolCall.input, and the chat panels
 * reading the streamed tool part, sees the same folded numbers and therefore
 * multiplies in the same order.
 */
export function normalizeEstimateLineDays<T extends EstimateLineDays>(line: T): T {
  const { quantity, days } = line;
  if (!Number.isFinite(days) || Number.isInteger(days)) return line;
  if (!Number.isFinite(quantity)) return line;
  return { ...line, quantity: quantity * days, days: 1 };
}

/**
 * Rounds a fractional shoot-day count to the whole day the column can hold.
 *
 * Estimate.shootDays, BidScenario.shootDays and the scope snapshot are all
 * `Int?`. Unlike a line item there is no second multiplier to fold into, and
 * shootDays carries no money (it is scope metadata), so rounding is
 * lossless where it matters. Any partial day still occupies a day on a call
 * sheet, so a positive fraction never rounds away to zero.
 */
export function normalizeShootDays(value: number): number {
  if (!Number.isFinite(value)) return value;
  if (Number.isInteger(value)) return value;
  const rounded = Math.round(value);
  return value > 0 && rounded < 1 ? 1 : rounded;
}

const PERCENT_RATE_TYPES: ReadonlySet<RateType> = new Set([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
]);

/** The frozen six-category labor cost base for payroll/fringe charges. */
const PAYROLL_BASE_CATEGORIES: ReadonlySet<LineItemCategory> = new Set([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);

/** Categories excluded from the pre-markup PERCENT_OF_BTL cost base. */
const BTL_EXCLUDED_CATEGORIES: ReadonlySet<LineItemCategory> = new Set([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

/**
 * The generated line-item payload, the AI tool's output contract.
 * The .describe() strings steer the model; do not edit them casually.
 */
const generatedLineItemObjectSchema = z.object({
  name: z.string(),
  category: z.enum(LINE_ITEM_CATEGORIES),
  department: z.string(),
  rateType: z.enum(RATE_TYPES),
  unitRate: z
    .number()
    .describe(
      "Whole US dollars after markup for DAY/HOUR/FLAT, rounded to nearest $50. Example: Director at $2,500/day → unitRate: 2500. DP at $1,500/day → unitRate: 1500. PA at $250/day → unitRate: 250. EXCEPTION for PER_MILE: express in cents (e.g., $0.76/mile → unitRate: 76). EXCEPTION for PERCENT_OF_TOTAL/PERCENT_OF_BTL/PERCENT_OF_PAYROLL: express the percent number (e.g. 25 means 25%, 10 means 10%); the server computes the dollar value.",
    ),
  quantity: z.number().describe("Number of units (people, items, miles). For percentage rate types: 1."),
  days: z
    .number()
    .describe(
      "Number of days. May be fractional for half-day lines (0.5): the fraction is folded into quantity on arrival, so the line total is unaffected. For percentage rate types: 1.",
    ),
  lineTotal: z
    .number()
    .int()
    .describe(
      "Total in whole US dollars. DAY/HOUR/FLAT: unitRate * quantity * days. PER_MILE: (unitRate / 100) * quantity * days, rounded. Percentage rate types: pass 0; server recomputes against the final matching base.",
    ),
  notes: z.string().nullable(),
  // Optional fields accept null as absent: models routinely emit explicit
  // nulls for fields they cannot ground (exactly the honest behavior the
  // provenance rules demand), and a strict .optional() rejects the whole
  // payload for it. Nulls are coerced to undefined at the normalize seam.
  baseRate: z
    .number()
    .nullable()
    .optional()
    .describe("Pre-markup cost rate in whole US dollars. Example: DP base $1,200 → baseRate: 1200. For PER_MILE only: in cents. Omit for percentage rate types."),
  markupPercent: z.number().nullable().optional(),
  isOwnerLabor: z.boolean().nullable().optional(),
  rateBasis: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Short source-backed rate basis, e.g. regional 2026 crew-rate reference, in-house field benchmark, AICP-style markup formula, vendor/subrental quote assumption.",
    ),
  sourceClass: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Evidence class for this rate, e.g. official_rate_reference, field_intelligence, curated_bid_strategy, curated_research_synthesis, or estimator_assumption.",
    ),
  sourceDocument: z
    .string()
    .nullable()
    .optional()
    .describe("Specific retrieved document or benchmark used for the rate when available."),
  confidence: z.enum(["high", "medium", "low"]).nullable().optional(),
});

/**
 * The generated line item as every consumer receives it: identical shape to
 * the object above, with a fractional `days` already folded into `quantity`.
 *
 * The transform runs on parse, which is what the AI SDK does before it emits
 * the tool part, so the fold lands before the value can reach the integer
 * `days` column (lib/scope-estimate-generation.ts) or the whole-number HTTP
 * validator (positiveDaysField). The generated JSON Schema still advertises
 * the pre-fold input shape, so the model is not steered away from half days.
 */
export const generatedLineItemSchema =
  generatedLineItemObjectSchema.transform(normalizeEstimateLineDays);

export type GeneratedLineItem = z.infer<typeof generatedLineItemSchema>;

/** Persistence-side line item, integer cents / integer bps only. */
export interface NormalizedLineItem {
  name: string;
  category: LineItemCategory;
  department: string;
  rateType: RateType;
  quantity: number;
  days: number;
  /** Cents per unit for money rate types; 0 for percent types. */
  unitRateCents: number;
  /** Basis points for percent types (25% → 2500); null otherwise. */
  percentBps: number | null;
  /** Recomputed line total in cents; 0 for percent types until scenario math resolves it. */
  lineTotalCents: number;
  baseRateCents?: number;
  markupPercent?: number;
  notes: string | null;
  isOwnerLabor?: boolean;
  rateBasis?: string;
  sourceClass?: string;
  sourceDocument?: string;
  confidence?: "high" | "medium" | "low";
}

/** Drift tolerance between the model's total and the recomputed one. */
const DRIFT_TOLERANCE_CENTS = 100;

export function normalizeGeneratedLineItem(generated: GeneratedLineItem): {
  line: NormalizedLineItem;
  warnings: string[];
} {
  const warnings: string[] = [];
  const isPercent = PERCENT_RATE_TYPES.has(generated.rateType);
  const isPerMile = generated.rateType === "PER_MILE";

  let unitRateCents = 0;
  let percentBps: number | null = null;
  let lineTotalCents = 0;

  if (isPercent) {
    percentBps = Math.round(generated.unitRate * 100);
  } else if (isPerMile) {
    // PE seam (C2): the generated PER_MILE unitRate is the donor's
    // cents-per-mile number ($0.76/mi → 76). The row convention, set by the
    // items route (payload × 100) and estimate-utils' PER_MILE `/ 100`
    // recompute branch, stores that number × 100 like every other rate, so
    // $0.76/mi persists as 7600. Storing the bare 76 here made a later
    // recompute read it as $0.0072/mi (100x under).
    unitRateCents = assertCents(
      Math.round(generated.unitRate * 100),
      "PER_MILE unitRate (cents-per-mile x100)"
    );
    lineTotalCents = mulCents(
      Math.round(unitRateCents / 100),
      generated.quantity * generated.days
    );
  } else {
    unitRateCents = dollarsToCents(generated.unitRate);
    lineTotalCents = mulCents(unitRateCents, generated.quantity * generated.days);
  }

  if (!isPercent) {
    const generatedTotalCents = dollarsToCents(generated.lineTotal);
    if (Math.abs(generatedTotalCents - lineTotalCents) > DRIFT_TOLERANCE_CENTS) {
      warnings.push(
        `Line "${generated.name}": generated total ${formatCents(generatedTotalCents)} ` +
          `differs from computed ${formatCents(lineTotalCents)}; using the computed value.`
      );
    }
  }

  const baseRateCents =
    generated.baseRate == null || isPercent
      ? undefined
      : isPerMile
        ? // PE seam (C2): same ×100 row convention as unitRateCents above.
          assertCents(
            Math.round(generated.baseRate * 100),
            "PER_MILE baseRate (cents-per-mile x100)"
          )
        : dollarsToCents(generated.baseRate);

  return {
    line: {
      name: generated.name,
      category: generated.category,
      department: generated.department,
      rateType: generated.rateType,
      quantity: generated.quantity,
      days: generated.days,
      unitRateCents,
      percentBps,
      lineTotalCents,
      baseRateCents,
      // Null-coerce the passthrough optionals (see the schema note above).
      markupPercent: generated.markupPercent ?? undefined,
      notes: generated.notes,
      isOwnerLabor: generated.isOwnerLabor ?? undefined,
      rateBasis: generated.rateBasis ?? undefined,
      sourceClass: generated.sourceClass ?? undefined,
      sourceDocument: generated.sourceDocument ?? undefined,
      confidence: generated.confidence ?? undefined,
    },
    warnings,
  };
}

export interface ScenarioTotals {
  /** Same order as input; percent lines carry their resolved lineTotalCents. */
  lines: NormalizedLineItem[];
  /** Sum of all non-percent lines. */
  subtotalCents: number;
  /** Pre-markup non-ATL cost, the PERCENT_OF_BTL base. */
  btlBaseCents: number;
  /** Six labor categories at cost, excluding owner labor. */
  payrollBaseCents: number;
  /** subtotal + resolved percent lines. */
  totalCents: number;
}

/**
 * Resolves percent lines against their bases and totals the scenario.
 * All bases are computed from NON-percent lines only, no percent-on-percent
 * circularity, deterministic in one pass.
 */
export function computeScenarioTotals(lines: NormalizedLineItem[]): ScenarioTotals {
  const nonPercent = lines.filter((l) => l.percentBps == null);
  const subtotalCents = sumCents(nonPercent.map((l) => l.lineTotalCents));

  const costTotalCents = (line: NormalizedLineItem): number => {
    if (line.baseRateCents == null) return line.lineTotalCents;
    const rateCents =
      line.rateType === "PER_MILE"
        ? Math.round(line.baseRateCents / 100)
        : line.baseRateCents;
    return mulCents(rateCents, line.quantity * line.days);
  };
  const btlBaseCents = sumCents(
    nonPercent
      .filter((l) => !BTL_EXCLUDED_CATEGORIES.has(l.category))
      .map(costTotalCents)
  );
  const payrollBaseCents = sumCents(
    nonPercent
      .filter((l) => !l.isOwnerLabor)
      .filter((l) => PAYROLL_BASE_CATEGORIES.has(l.category))
      .map(costTotalCents)
  );

  let percentSumCents = 0;
  const resolved = lines.map((l) => {
    if (l.percentBps == null) return l;
    const base =
      l.rateType === "PERCENT_OF_BTL"
        ? btlBaseCents
        : l.rateType === "PERCENT_OF_PAYROLL"
          ? payrollBaseCents
          : subtotalCents;
    const lineTotalCents = applyBps(base, l.percentBps);
    percentSumCents += lineTotalCents;
    return { ...l, lineTotalCents };
  });

  return {
    lines: resolved,
    subtotalCents,
    btlBaseCents,
    payrollBaseCents,
    totalCents: subtotalCents + percentSumCents,
  };
}
