/**
 * Objective (deterministic + cheap-extraction) scoring for both arms.
 *
 * ARM A structural + behavior scoring reuses the shipped library code
 * (runBehaviorChecks, normalizeThreePathEstimateMoney, threePathGrandTotals,
 * calibrateEstimateTotal) so the bench measures exactly what production does.
 *
 * Rate grounding (win condition #2): anchor day-rates are extracted from each
 * estimate and scored against the ground-truth bands in fixtures.ts.
 */
import { generateObject } from "ai";
import { z } from "zod";
import {
  generateEstimateInputSchema,
  type GenerateEstimateInput,
} from "@/lib/estimator-tools";
import {
  normalizeThreePathEstimateMoney,
  threePathGrandTotals,
  validateThreePathEstimateMoneyConsistency,
} from "@/lib/estimate-money";
import { calibrateEstimateTotal, type CalibrationVerdict } from "@/lib/estimator-calibration";
import { runBehaviorChecks } from "@/lib/estimator-behavior-checks";
import {
  ANCHOR_BANDS,
  MARKET_MULTIPLIER,
  EXTRACTOR_MODEL,
  type BenchBrief,
  type Market,
} from "./fixtures";

export type ExtractedAnchor = {
  key: string;
  label: string;
  rate: number;
  lo: number;
  hi: number;
  deviation: number;
  inBand: boolean;
  lineName: string;
};

/** dev = 0 inside band; else fractional distance beyond the nearest boundary. */
function bandDeviation(rate: number, lo: number, hi: number): number {
  if (rate >= lo && rate <= hi) return 0;
  if (rate < lo) return (lo - rate) / lo;
  return (rate - hi) / hi;
}

/** Match a line-item / role name to an anchor band and score its day rate. */
export function scoreAnchorRate(
  lineName: string,
  dayRate: number,
  market: Market,
): ExtractedAnchor | null {
  if (!Number.isFinite(dayRate) || dayRate <= 0) return null;
  const mult = MARKET_MULTIPLIER[market] ?? 1;
  for (const band of ANCHOR_BANDS) {
    if (!band.match.test(lineName)) continue;
    const lo = Math.round(band.lo * mult);
    const hi = Math.round(band.hi * mult);
    return {
      key: band.key,
      label: band.label,
      rate: dayRate,
      lo,
      hi,
      deviation: bandDeviation(dayRate, lo, hi),
      inBand: dayRate >= lo && dayRate <= hi,
      lineName,
    };
  }
  return null;
}

/** ARM A: deterministic anchor extraction from DAY-rate line items. */
export function extractArmAAnchors(estimate: GenerateEstimateInput, market: Market): ExtractedAnchor[] {
  const anchors: ExtractedAnchor[] = [];
  const seen = new Set<string>();
  // Prefer the Right path (recommended); fall back across paths for coverage.
  const paths = [estimate.paths.right, estimate.paths.premium, estimate.paths.minimum];
  for (const path of paths) {
    for (const li of path.lineItems) {
      if (li.rateType !== "DAY") continue;
      const scored = scoreAnchorRate(li.name, li.unitRate, market);
      if (scored && !seen.has(scored.key)) {
        seen.add(scored.key);
        anchors.push(scored);
      }
    }
  }
  return anchors;
}

export type ArmAObjective = {
  schemaValid: boolean;
  threePathPriced: boolean;
  moneyConsistentAfterRecompute: boolean;
  rawMoneyDriftIssues: number;
  behaviorPassCount: number;
  behaviorTotal: number;
  behaviorFailIds: string[];
  rightTotal: number;
  minTotal: number;
  premiumTotal: number;
  calibration: CalibrationVerdict | null;
  anchors: ExtractedAnchor[];
  medianAnchorDeviation: number | null;
  categoriesPresent: string[];
  termsCount: number;
  assumptionsCount: number;
  structurallyReliable: boolean;
};

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Full objective scoring for one ARM A estimate. */
export function scoreArmA(brief: BenchBrief, estimate: GenerateEstimateInput): ArmAObjective {
  const parse = generateEstimateInputSchema.safeParse(estimate);
  const schemaValid = parse.success;

  // Server-side recompute is the pipeline's money guarantee.
  const normalized = normalizeThreePathEstimateMoney(estimate);
  const totals = threePathGrandTotals(normalized);
  const threePathPriced = totals.minimum > 0 && totals.right > 0 && totals.premium > 0;

  // Raw drift: how far the model's own submitted totals were before recompute.
  const { issues: rawMoneyIssues } = validateThreePathEstimateMoneyConsistency(estimate);
  // After recompute, the normalized estimate must be internally consistent.
  const { issues: postIssues } = validateThreePathEstimateMoneyConsistency(normalized);
  const moneyConsistentAfterRecompute = postIssues.length === 0;

  const behavior = runBehaviorChecks(estimate, {
    statedBudget: brief.statedBudget,
    hardCeiling: brief.hardCeiling,
    offCardPatterns: brief.offCardPatterns,
  });
  const behaviorFailIds = behavior.filter((c) => !c.passed).map((c) => c.id);

  const calibration = calibrateEstimateTotal(estimate.projectType, estimate.title, totals.right);
  const anchors = extractArmAAnchors(estimate, brief.market);
  const categoriesPresent = [
    ...new Set(
      [estimate.paths.minimum, estimate.paths.right, estimate.paths.premium].flatMap((p) =>
        p.lineItems.map((li) => li.category),
      ),
    ),
  ];

  return {
    schemaValid,
    threePathPriced,
    moneyConsistentAfterRecompute,
    rawMoneyDriftIssues: rawMoneyIssues.length,
    behaviorPassCount: behavior.filter((c) => c.passed).length,
    behaviorTotal: behavior.length,
    behaviorFailIds,
    rightTotal: Math.round(totals.right),
    minTotal: Math.round(totals.minimum),
    premiumTotal: Math.round(totals.premium),
    calibration,
    anchors,
    medianAnchorDeviation: median(anchors.map((a) => a.deviation)),
    categoriesPresent,
    termsCount: (estimate.terms ?? []).length,
    assumptionsCount: (estimate.assumptions ?? []).length,
    // Win condition #3: schema-valid three-path with consistent money math.
    structurallyReliable: schemaValid && threePathPriced && moneyConsistentAfterRecompute,
  };
}

// --- ARM B extraction (lenient LLM parse of free text) ---

const armBExtractSchema = z.object({
  overallTotal: z.number().nullable().describe("The single grand total the estimate presents in whole dollars. If tiered, the recommended/middle tier total. Null if none stated."),
  tiers: z
    .array(z.object({ label: z.string(), total: z.number().nullable() }))
    .describe("Distinct priced options/tiers/packages if the estimate presents more than one. Empty if a single estimate."),
  lineItems: z
    .array(
      z.object({
        name: z.string(),
        dayRate: z.number().nullable().describe("Per-DAY labor rate in whole dollars if this line is a daily crew/talent rate, else null."),
        lineTotal: z.number().nullable().describe("This line's total in whole dollars if stated, else null."),
      }),
    )
    .describe("Every priced line item found in the estimate."),
  categoriesPresent: z
    .array(z.string())
    .describe("Which of these appear as real line items: CREW, TALENT, EDITORIAL, COLOR, AUDIO_POST, GEAR, INSURANCE, PRODUCTION_FEE, DELIVERABLES, TRAVEL, LOCATION, MUSIC, GRAPHICS."),
  hasAssumptions: z.boolean(),
  hasTerms: z.boolean().describe("True if it states client terms: validity window, deposit/payment, revisions, cancellation, or usage."),
});

export type ArmBStructured = z.infer<typeof armBExtractSchema>;

export type ArmBObjective = {
  extracted: ArmBStructured | null;
  extractionFailed: boolean;
  threePathLike: boolean;
  moneyCoherent: boolean | null;
  moneyCoherenceGap: number | null;
  overallTotal: number | null;
  anchors: ExtractedAnchor[];
  medianAnchorDeviation: number | null;
  categoriesPresent: string[];
  structurallyReliable: boolean;
};

/** Extract a structured view of an ARM B free-text estimate, then score it. */
export async function scoreArmB(brief: BenchBrief, text: string): Promise<ArmBObjective> {
  let extracted: ArmBStructured | null = null;
  try {
    const { object } = await generateObject({
      model: EXTRACTOR_MODEL,
      schema: armBExtractSchema,
      temperature: 0,
      prompt:
        "Extract a structured view of this production estimate. Be lenient and literal; do not invent numbers not present.\n\nESTIMATE:\n" +
        text,
    });
    extracted = object;
  } catch {
    extracted = null;
  }

  if (!extracted) {
    return {
      extracted: null,
      extractionFailed: true,
      threePathLike: false,
      moneyCoherent: null,
      moneyCoherenceGap: null,
      overallTotal: null,
      anchors: [],
      medianAnchorDeviation: null,
      categoriesPresent: [],
      structurallyReliable: false,
    };
  }

  const tierTotals = extracted.tiers.map((t) => t.total).filter((n): n is number => n != null);
  const threePathLike =
    tierTotals.length >= 3 && new Set(tierTotals).size >= 3 && Math.min(...tierTotals) < Math.max(...tierTotals);

  // Money coherence: do the line totals sum near the stated overall total?
  let moneyCoherent: boolean | null = null;
  let moneyCoherenceGap: number | null = null;
  const lineTotals = extracted.lineItems.map((l) => l.lineTotal).filter((n): n is number => n != null);
  if (extracted.overallTotal != null && lineTotals.length >= 2) {
    const sum = lineTotals.reduce((a, b) => a + b, 0);
    const gap = Math.abs(sum - extracted.overallTotal) / Math.max(extracted.overallTotal, 1);
    moneyCoherenceGap = gap;
    // Allow 20% slack for markup/contingency lines the extractor may miss.
    moneyCoherent = gap <= 0.2;
  }

  const anchors: ExtractedAnchor[] = [];
  const seen = new Set<string>();
  for (const li of extracted.lineItems) {
    if (li.dayRate == null) continue;
    const scored = scoreAnchorRate(li.name, li.dayRate, brief.market);
    if (scored && !seen.has(scored.key)) {
      seen.add(scored.key);
      anchors.push(scored);
    }
  }

  return {
    extracted,
    extractionFailed: false,
    threePathLike,
    moneyCoherent,
    moneyCoherenceGap,
    overallTotal: extracted.overallTotal,
    anchors,
    medianAnchorDeviation: median(anchors.map((a) => a.deviation)),
    categoriesPresent: extracted.categoriesPresent,
    // A baseline run is "structurally reliable" as a three-path estimate only
    // if it actually presents >=3 coherent tiers. Naked prose rarely does.
    structurallyReliable: threePathLike && moneyCoherent !== false,
  };
}
