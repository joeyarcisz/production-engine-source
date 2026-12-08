import { generateObject } from "ai";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { z } from "zod";

import {
  formatEstimateDollars,
  normalizeThreePathEstimateMoney,
  recomputeEstimateLineTotals,
  threePathGrandTotals,
} from "./estimate-money";
import { findEstimateClaimHonestyViolations } from "./estimator-behavior-checks";
import {
  ESTIMATE_PATH_KEYS,
  generateEstimateInputSchema,
  type EstimatePathKey,
  type GenerateEstimateInput,
} from "./estimator-tools";

export type ClientBudget = {
  amount: number;
  kind: "hard_ceiling" | "soft_target";
  quote: string;
};

export type BudgetGuardReport = {
  verdict: "clean" | "repaired" | "fallback" | "error";
  clientBudget: ClientBudget | null;
  violations: string[];
  repairAttempts: number;
  trueTotals: { minimum: number; right: number; premium: number };
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
};

export type RepairEdit =
  | {
      op: "drop_item";
      path: "minimum" | "right" | "premium";
      itemName: string;
    }
  | {
      op: "set_quantity";
      path: "minimum" | "right" | "premium";
      itemName: string;
      quantity?: number;
      days?: number;
    };

export type RepairProse = {
  recommendationReason: string;
  recommendedPath?: "minimum" | "right" | "premium";
  summaries?: Partial<Record<"minimum" | "right" | "premium", string>>;
  whyTheseNumbers?: Partial<
    Record<"minimum" | "right" | "premium", string>
  >;
  warningsReplace?: string[];
  assumptionsReplace?: string[];
};

export type RepairResult = {
  edits: RepairEdit[];
  prose: RepairProse;
  usage: BudgetGuardReport["usage"];
};

type RepairInput = {
  estimate: GenerateEstimateInput;
  clientBudget: ClientBudget | null;
  trueTotals: BudgetGuardReport["trueTotals"];
  violations: string[];
  attempt: number;
};

type RepairFn = (input: RepairInput) => Promise<RepairResult>;

const pathKeySchema = z.enum(ESTIMATE_PATH_KEYS);
const repairEditSchema = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("drop_item"),
      path: pathKeySchema,
      itemName: z.string(),
    })
    .strict(),
  z
    .object({
      op: z.literal("set_quantity"),
      path: pathKeySchema,
      itemName: z.string(),
      quantity: z.number().optional(),
      days: z.number().optional(),
    })
    .strict(),
]);
const partialPathCopySchema = z
  .object({
    minimum: z.string().optional(),
    right: z.string().optional(),
    premium: z.string().optional(),
  })
  .strict();
const repairProseSchema = z
  .object({
    recommendationReason: z.string(),
    recommendedPath: pathKeySchema.optional(),
    summaries: partialPathCopySchema.optional(),
    whyTheseNumbers: partialPathCopySchema.optional(),
    warningsReplace: z.array(z.string()).optional(),
    assumptionsReplace: z.array(z.string()).optional(),
  })
  .strict();
const repairOutputSchema = z
  .object({
    edits: z.array(repairEditSchema),
    prose: repairProseSchema,
  })
  .strict();
const usageSchema = z
  .object({
    inputTokens: z.number(),
    outputTokens: z.number(),
    totalTokens: z.number(),
  })
  .strict();
const repairResultSchema = repairOutputSchema
  .extend({ usage: usageSchema })
  .strict();

const ZERO_USAGE: BudgetGuardReport["usage"] = {
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
};
const PLACEHOLDER_PHRASES = [
  "the amount shown",
  "the range shown",
  "the stated range",
  "the applicable band",
  "the required coverage level",
] as const;

function matchedPlaceholderPhrase(text: string): string | null {
  const lowered = text.toLowerCase();
  return PLACEHOLDER_PHRASES.find((phrase) => lowered.includes(phrase)) ?? null;
}

const SLOT_PATTERN = /\{\{(MIN_TOTAL|RIGHT_TOTAL|PREMIUM_TOTAL|REC_TOTAL|BUDGET|GAP)\}\}/g;

function slotValues(
  totals: BudgetGuardReport["trueTotals"],
  recommendedPath: EstimatePathKey,
  clientBudget: ClientBudget | null,
): Record<string, string> {
  const values: Record<string, string> = {
    MIN_TOTAL: formatEstimateDollars(totals.minimum),
    RIGHT_TOTAL: formatEstimateDollars(totals.right),
    PREMIUM_TOTAL: formatEstimateDollars(totals.premium),
    REC_TOTAL: formatEstimateDollars(totals[recommendedPath]),
  };
  if (clientBudget !== null) {
    values.BUDGET = formatEstimateDollars(clientBudget.amount);
    values.GAP = formatEstimateDollars(
      Math.abs(totals[recommendedPath] - clientBudget.amount),
    );
  }
  return values;
}

function substituteSlots(text: string, values: Record<string, string>): string {
  return text.replace(SLOT_PATTERN, (match, token) => values[token] ?? match);
}

// Fills every prose field the repair actually wrote with real recomputed
// dollar amounts in place of its {{...}} tokens, mutating recomputed in
// place. Returns false if any token failed to resolve (unknown token, or
// a {{BUDGET}}/{{GAP}} token used with no client budget), which the
// caller treats as a rejected repair attempt so an unresolved slot never
// ships to the client.
function substituteRepairSlots(
  recomputed: GenerateEstimateInput,
  repair: RepairResult,
  clientBudget: ClientBudget | null,
): boolean {
  const totals = threePathGrandTotals(recomputed);
  const values = slotValues(totals, recomputed.recommendedPath, clientBudget);
  let unresolved = false;
  const apply = (text: string): string => {
    const result = substituteSlots(text, values);
    if (result.includes("{{")) unresolved = true;
    return result;
  };

  recomputed.recommendationReason = apply(recomputed.recommendationReason);
  for (const key of ESTIMATE_PATH_KEYS) {
    if (repair.prose.summaries?.[key] !== undefined) {
      recomputed.paths[key].summary = apply(recomputed.paths[key].summary);
    }
    if (repair.prose.whyTheseNumbers?.[key] !== undefined) {
      recomputed.paths[key].whyTheseNumbers = apply(
        recomputed.paths[key].whyTheseNumbers,
      );
    }
  }
  if (repair.prose.warningsReplace !== undefined) {
    recomputed.warnings = recomputed.warnings.map(apply);
  }
  if (repair.prose.assumptionsReplace !== undefined) {
    recomputed.assumptions = recomputed.assumptions.map(apply);
  }
  return !unresolved;
}

function addUsage(
  left: BudgetGuardReport["usage"],
  right: BudgetGuardReport["usage"],
): BudgetGuardReport["usage"] {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function readUsage(value: unknown): BudgetGuardReport["usage"] {
  if (typeof value !== "object" || value === null || !("usage" in value)) {
    return ZERO_USAGE;
  }
  const parsed = usageSchema.safeParse(value.usage);
  return parsed.success ? parsed.data : ZERO_USAGE;
}

function recomputedEstimate(
  estimate: GenerateEstimateInput,
): GenerateEstimateInput {
  return {
    ...estimate,
    paths: {
      minimum: {
        ...estimate.paths.minimum,
        lineItems: recomputeEstimateLineTotals(
          estimate.paths.minimum.lineItems,
        ),
      },
      right: {
        ...estimate.paths.right,
        lineItems: recomputeEstimateLineTotals(estimate.paths.right.lineItems),
      },
      premium: {
        ...estimate.paths.premium,
        lineItems: recomputeEstimateLineTotals(
          estimate.paths.premium.lineItems,
        ),
      },
    },
  };
}

function trueTotals(
  estimate: GenerateEstimateInput,
): BudgetGuardReport["trueTotals"] {
  return threePathGrandTotals(recomputedEstimate(estimate));
}

function normalizeMatchText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function strippedQuote(value: string): string {
  return value
    .trim()
    .replace(/^[\s"'“”‘’.,;:!?()[\]{}]+/, "")
    .replace(/[\s"'“”‘’.,;:!?()[\]{}]+$/, "");
}

function quoteContainsAmount(quote: string, amount: number): boolean {
  if (!Number.isFinite(amount)) return false;
  const rounded = Math.round(amount);
  const forms = [String(rounded), rounded.toLocaleString("en-US")];
  if (rounded % 1_000 === 0) forms.push(`${rounded / 1_000}k`);
  const normalizedQuote = quote.toLowerCase();
  return forms.some((form) => {
    const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\d])${escaped}(?=$|[^\\d])`, "i").test(
      normalizedQuote,
    );
  });
}

function validateClientBudget(
  clientBudget: ClientBudget | null,
  briefText: string,
): { budget: ClientBudget | null; rejection: string | null } {
  if (clientBudget === null) return { budget: null, rejection: null };
  const quote = strippedQuote(clientBudget.quote);
  if (!quote) {
    return {
      budget: null,
      rejection: "extraction_rejected: budget quote is empty",
    };
  }
  if (!normalizeMatchText(briefText).includes(normalizeMatchText(quote))) {
    return {
      budget: null,
      rejection: "extraction_rejected: budget quote is not verbatim in the brief",
    };
  }
  if (!quoteContainsAmount(quote, clientBudget.amount)) {
    return {
      budget: null,
      rejection: "extraction_rejected: budget quote does not contain the extracted amount",
    };
  }
  return { budget: clientBudget, rejection: null };
}

function proseFields(
  estimate: GenerateEstimateInput,
): Array<{ field: string; text: string }> {
  return [
    { field: "recommendationReason", text: estimate.recommendationReason },
    ...estimate.priceMovers.map((text, index) => ({
      field: `priceMovers[${index}]`,
      text,
    })),
    ...estimate.warnings.map((text, index) => ({
      field: `warnings[${index}]`,
      text,
    })),
    ...estimate.assumptions.map((text, index) => ({
      field: `assumptions[${index}]`,
      text,
    })),
    ...estimate.terms.map((text, index) => ({
      field: `terms[${index}]`,
      text,
    })),
    ...ESTIMATE_PATH_KEYS.flatMap((key) => {
      const path = estimate.paths[key];
      return [
        { field: `paths.${key}.summary`, text: path.summary },
        { field: `paths.${key}.crewShape`, text: path.crewShape },
        {
          field: `paths.${key}.whyTheseNumbers`,
          text: path.whyTheseNumbers,
        },
        ...path.notIncluded.map((text, index) => ({
          field: `paths.${key}.notIncluded[${index}]`,
          text,
        })),
        ...path.lineItems.flatMap((line, index) =>
          line.notes
            ? [
                {
                  field: `paths.${key}.lineItems[${index}].notes`,
                  text: line.notes,
                },
              ]
            : [],
        ),
      ];
    }),
  ];
}

function gateEstimate(
  estimate: GenerateEstimateInput,
  clientBudget: ClientBudget | null,
): {
  violations: string[];
  trueTotals: BudgetGuardReport["trueTotals"];
} {
  const totals = trueTotals(estimate);
  const violations: string[] = [];

  if (!(totals.minimum < totals.right)) {
    violations.push(
      `ladder: minimum total ${totals.minimum} must be below right total ${totals.right}`,
    );
  }
  if (totals.premium < totals.right) {
    violations.push(
      `ladder: premium total ${totals.premium} must not be below right total ${totals.right}`,
    );
  }
  if (
    clientBudget?.kind === "hard_ceiling" &&
    totals.premium > clientBudget.amount
  ) {
    violations.push(
      `ladder: premium total ${totals.premium} exceeds hard cap ${clientBudget.amount}`,
    );
  }

  if (clientBudget?.kind === "hard_ceiling") {
    if (totals.right > clientBudget.amount) {
      violations.push(
        `hard_ceiling: right path totals ${totals.right} over cap ${clientBudget.amount}`,
      );
    }
    if (totals.premium > clientBudget.amount) {
      violations.push(
        `hard_ceiling: premium path totals ${totals.premium} over cap ${clientBudget.amount}`,
      );
    }
  }
  if (clientBudget?.kind === "soft_target") {
    const recommendedTotal = totals[estimate.recommendedPath];
    const upper = clientBudget.amount * 1.1;
    if (recommendedTotal > upper) {
      violations.push(
        `soft_target: recommended path ${estimate.recommendedPath} totals ${recommendedTotal} over upper bound ${upper}`,
      );
    }
  }

  for (const violation of findEstimateClaimHonestyViolations({
    estimate,
    trueTotals: totals,
    statedBudget: clientBudget?.amount,
  })) {
    violations.push(
      `claim_honesty: ${violation.field}: ${violation.reason}`,
    );
  }

  violations.push(...estimatePlaceholderViolations(estimate));

  return { violations, trueTotals: totals };
}

function frozenLineValue(line: Record<string, unknown>): string {
  const frozen = { ...line };
  delete frozen.quantity;
  delete frozen.days;
  delete frozen.lineTotal;
  return JSON.stringify(frozen);
}

function lineItemDiffIsAllowed(
  before: GenerateEstimateInput,
  after: GenerateEstimateInput,
): boolean {
  for (const key of ESTIMATE_PATH_KEYS) {
    const available = before.paths[key].lineItems.map((line) => ({
      value: frozenLineValue(line),
      used: false,
    }));
    for (const line of after.paths[key].lineItems) {
      const value = frozenLineValue(line);
      const match = available.find((candidate) => !candidate.used && candidate.value === value);
      if (!match) return false;
      match.used = true;
    }
  }
  return true;
}

function appendNotIncluded(values: string[], itemName: string): string[] {
  return values.includes(itemName) ? values : [...values, itemName];
}

function applyRepair(
  before: GenerateEstimateInput,
  repair: RepairResult,
  clientBudget: ClientBudget | null,
): GenerateEstimateInput | null {
  const candidate = structuredClone(before);
  for (const edit of repair.edits) {
    const path = candidate.paths[edit.path];
    const index = path.lineItems.findIndex((line) => line.name === edit.itemName);
    if (index < 0) continue;

    if (edit.op === "drop_item") {
      path.lineItems.splice(index, 1);
      path.notIncluded = appendNotIncluded(path.notIncluded, edit.itemName);
      continue;
    }

    const line = path.lineItems[index];
    if (
      edit.quantity !== undefined &&
      (!Number.isFinite(edit.quantity) ||
        edit.quantity < 0 ||
        edit.quantity > line.quantity)
    ) {
      return null;
    }
    if (
      edit.days !== undefined &&
      (!Number.isFinite(edit.days) || edit.days < 0 || edit.days > line.days)
    ) {
      return null;
    }
    if (edit.quantity !== undefined) line.quantity = edit.quantity;
    if (edit.days !== undefined) line.days = edit.days;
  }

  candidate.recommendationReason = repair.prose.recommendationReason;
  if (repair.prose.recommendedPath !== undefined) {
    candidate.recommendedPath = repair.prose.recommendedPath;
  }
  for (const key of ESTIMATE_PATH_KEYS) {
    const summary = repair.prose.summaries?.[key];
    if (summary !== undefined) candidate.paths[key].summary = summary;
    const whyTheseNumbers = repair.prose.whyTheseNumbers?.[key];
    if (whyTheseNumbers !== undefined) {
      candidate.paths[key].whyTheseNumbers = whyTheseNumbers;
    }
  }
  if (repair.prose.warningsReplace !== undefined) {
    candidate.warnings = repair.prose.warningsReplace;
  }
  if (repair.prose.assumptionsReplace !== undefined) {
    candidate.assumptions = repair.prose.assumptionsReplace;
  }

  const recomputed = recomputedEstimate(candidate);
  if (!substituteRepairSlots(recomputed, repair, clientBudget)) return null;
  if (!lineItemDiffIsAllowed(before, recomputed)) return null;
  const parsed = generateEstimateInputSchema.safeParse(recomputed);
  return parsed.success ? parsed.data : null;
}

function defaultRepairFn(params: {
  model: string;
  routeLabel: string;
  briefText: string;
}): RepairFn {
  return async (input) => {
    const budgetFacts = input.clientBudget
      ? `Client budget quote: ${JSON.stringify(input.clientBudget.quote)}\nBudget kind: ${input.clientBudget.kind}\nBudget amount: ${input.clientBudget.amount}`
      : "No validated client budget was extracted.";
    const result = await withModelGatewayRetry(
      () =>
        generateObject({
          model: params.model,
          schema: repairOutputSchema,
          temperature: 0.2,
          maxOutputTokens: 6_000,
          prompt: `You are a senior line producer fixing an estimate before it goes to the client.

    Route: ${params.routeLabel}
    Attempt: ${input.attempt}
    Brief: ${params.briefText}
    ${budgetFacts}
    True recomputed totals: ${JSON.stringify(input.trueTotals)}
    Violations:
    ${input.violations.join("\n")}
    Each violation line above already states the exact true numbers behind it. You must address every one of them.

    Current estimate JSON:
    ${JSON.stringify(input.estimate)}

    Fit the flagged paths by dropping items or reducing quantity or days only. Never change a rate. Never add an item. Name every cut in notIncluded, the code also appends dropped names.

    Rewrite recommendationReason and any flagged prose so every dollar claim is honest. NEVER write a literal dollar figure for any path's total, minimum, right, or premium: your edits change the true totals in ways you cannot predict exactly, and a wrong guess creates a new violation. Instead use these slots, and the code substitutes the real recomputed dollar amount after your edits are applied: {{MIN_TOTAL}}, {{RIGHT_TOTAL}}, {{PREMIUM_TOTAL}} for each path's total, {{REC_TOTAL}} for the recommended path's total, {{BUDGET}} for the client's stated amount, {{GAP}} for the absolute dollar difference between the recommended path's total and the budget. The client's own stated number may be written verbatim, for example "$9,000", or as {{BUDGET}}, either is fine since it never changes. Recommend the path that best serves the client at or under the stated number when one exists. Keep the client's own number in the first sentence of recommendationReason, verbatim or as {{BUDGET}}. Return only edits and rewritten prose fields.`,
        }),
      { route: "estimator.budget-guard-repair" },
    );
    const inputTokens = Number(result.usage?.inputTokens ?? 0) || 0;
    const outputTokens = Number(result.usage?.outputTokens ?? 0) || 0;
    const totalTokens =
      Number(result.usage?.totalTokens ?? inputTokens + outputTokens) ||
      inputTokens + outputTokens;
    return {
      ...result.object,
      usage: { inputTokens, outputTokens, totalTokens },
    };
  };
}

// On an exact total tie, prefer the stronger execution: premium over
// right over minimum. Without this tie-break, a minimum/premium tie
// resolves to whichever comes first in ESTIMATE_PATH_KEYS (minimum),
// which recommends the leanest path at the full cap while a cheaper
// Right sits unused and reads backwards to the client.
const RE_ANCHOR_TIE_BREAK_RANK: Record<EstimatePathKey, number> = {
  premium: 2,
  right: 1,
  minimum: 0,
};

export function fittingPaths(
  totals: BudgetGuardReport["trueTotals"],
  clientBudget: ClientBudget | null,
): EstimatePathKey[] {
  const upper =
    clientBudget === null
      ? Number.POSITIVE_INFINITY
      : clientBudget.kind === "hard_ceiling"
        ? clientBudget.amount
        : clientBudget.amount * 1.1;
  return ESTIMATE_PATH_KEYS.filter((key) => totals[key] <= upper).sort(
    (pathA, pathB) =>
      totals[pathB] - totals[pathA] ||
      RE_ANCHOR_TIE_BREAK_RANK[pathB] - RE_ANCHOR_TIE_BREAK_RANK[pathA],
  );
}

// Trims estimate.paths[pathKey] down toward cap by dropping whole line
// items, never scaling quantities. Each pass prefers the SMALLEST single
// item whose removal alone lands the path at or under cap, so the path
// keeps as much value as possible instead of overshooting far below it.
// If no single item's removal both fits under cap and respects
// floorExclusive (the result must stay strictly greater than
// floorExclusive), it drops the smallest item that still respects the
// floor and repeats. If every remaining drop would cross the floor, or
// only one item is left, it stops and leaves the residual gap in place;
// the caller's gate re-check surfaces that as a violation.
function trimPathToCap(
  estimate: GenerateEstimateInput,
  pathKey: EstimatePathKey,
  cap: number,
  floorExclusive: number,
): GenerateEstimateInput {
  const candidate = structuredClone(estimate);
  const path = candidate.paths[pathKey];
  let recomputed = recomputedEstimate(candidate);
  while (path.lineItems.length > 1) {
    const total = threePathGrandTotals(recomputed)[pathKey];
    if (total <= cap) break;
    const computedItems = recomputed.paths[pathKey].lineItems;

    let fittingIndex = -1;
    let smallestAboveFloorIndex = -1;
    for (let index = 0; index < computedItems.length; index += 1) {
      const remainderIfDropped = total - computedItems[index].lineTotal;
      if (remainderIfDropped <= floorExclusive) continue;
      if (
        smallestAboveFloorIndex === -1 ||
        computedItems[index].lineTotal <
          computedItems[smallestAboveFloorIndex].lineTotal
      ) {
        smallestAboveFloorIndex = index;
      }
      if (
        remainderIfDropped <= cap &&
        (fittingIndex === -1 ||
          computedItems[index].lineTotal < computedItems[fittingIndex].lineTotal)
      ) {
        fittingIndex = index;
      }
    }
    const dropIndex = fittingIndex !== -1 ? fittingIndex : smallestAboveFloorIndex;
    if (dropIndex === -1) break;

    const [dropped] = path.lineItems.splice(dropIndex, 1);
    path.notIncluded = appendNotIncluded(path.notIncluded, dropped.name);
    recomputed = recomputedEstimate(candidate);
  }
  return recomputed;
}

// Premium has no floor other than staying a real path with at least one
// line item; Number.NEGATIVE_INFINITY means no floor bound applies.
function trimPremiumToHardCap(
  estimate: GenerateEstimateInput,
  cap: number,
): GenerateEstimateInput {
  return trimPathToCap(estimate, "premium", cap, Number.NEGATIVE_INFINITY);
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function removeSentences(
  text: string,
  shouldRemove: (sentence: string) => boolean,
): string {
  return splitSentences(text).filter((sentence) => !shouldRemove(sentence)).join(" ");
}

function pathFallbackSentence(
  key: EstimatePathKey,
  total: number,
): string {
  const label = key[0].toUpperCase() + key.slice(1);
  return `The ${label} path totals ${formatEstimateDollars(total)} and covers the retained scope for this path.`;
}

const GUARD_SUMMARY_TEMPLATE_MARKER = "covers the retained scope for this path";
const GENERIC_RECOMMENDATION_TAIL =
  "and protects the core schedule and delivery requirements";

function recommendationTailClause(summary: string): string {
  if (summary.includes(GUARD_SUMMARY_TEMPLATE_MARKER)) {
    return GENERIC_RECOMMENDATION_TAIL;
  }
  const boundary = summary.search(/[.:]/);
  const clause = (boundary === -1 ? summary : summary.slice(0, boundary)).trim();
  if (clause.length < 20) return GENERIC_RECOMMENDATION_TAIL;
  const lowered = clause[0].toLowerCase() + clause.slice(1);
  return `and buys ${lowered}`;
}

function fallbackRecommendationReason(
  path: EstimatePathKey,
  totals: BudgetGuardReport["trueTotals"],
  clientBudget: ClientBudget | null,
  fits: boolean,
  summary: string,
): string {
  const label = path[0].toUpperCase() + path.slice(1);
  const total = totals[path];
  if (clientBudget === null) {
    return `The ${label} path totals ${formatEstimateDollars(total)} and protects the strongest retained execution of the stated work.`;
  }
  const budgetLabel =
    clientBudget.kind === "hard_ceiling" ? "budget cap" : "budget target";
  if (!fits) {
    const gap = Math.max(0, total - clientBudget.amount);
    return `The ${label} path totals ${formatEstimateDollars(total)} against your ${formatEstimateDollars(clientBudget.amount)} ${budgetLabel}, with a budget gap of ${formatEstimateDollars(gap)}, and protects the minimum professional scope required to deliver the work.`;
  }
  const difference = clientBudget.amount - total;
  const relationship =
    Math.abs(difference) <= 1
      ? `matches your ${formatEstimateDollars(clientBudget.amount)} ${budgetLabel}`
      : difference > 0
        ? `leaves ${formatEstimateDollars(difference)} below your ${formatEstimateDollars(clientBudget.amount)} ${budgetLabel}`
        : `carries a budget overage of ${formatEstimateDollars(Math.abs(difference))} against your ${formatEstimateDollars(clientBudget.amount)} ${budgetLabel}`;
  return `The ${label} path totals ${formatEstimateDollars(total)}, ${relationship}, ${recommendationTailClause(summary)}.`;
}

function scrubFallbackProse(
  estimate: GenerateEstimateInput,
  clientBudget: ClientBudget | null,
): GenerateEstimateInput {
  const candidate = structuredClone(estimate);
  const normalized = normalizeThreePathEstimateMoney(candidate);
  const placeholderFields = new Set(
    proseFields(normalized)
      .filter((field) => matchedPlaceholderPhrase(field.text) !== null)
      .map((field) => field.field),
  );
  for (const key of ESTIMATE_PATH_KEYS) {
    const path = candidate.paths[key];
    for (let index = path.lineItems.length - 1; index >= 0; index -= 1) {
      if (
        path.lineItems.length > 1 &&
        placeholderFields.has(`paths.${key}.lineItems[${index}].notes`)
      ) {
        const [dropped] = path.lineItems.splice(index, 1);
        path.notIncluded = appendNotIncluded(path.notIncluded, dropped.name);
      }
    }
  }
  const totals = trueTotals(candidate);
  const honesty = findEstimateClaimHonestyViolations({
    estimate: candidate,
    trueTotals: totals,
    statedBudget: clientBudget?.amount,
  });
  const failingSentences = new Map<string, Set<string>>();
  for (const violation of honesty) {
    const sentences = failingSentences.get(violation.field) ?? new Set<string>();
    sentences.add(violation.sentence);
    failingSentences.set(violation.field, sentences);
  }
  const scrub = (field: string, text: string) =>
    placeholderFields.has(field)
      ? ""
      : removeSentences(
          text,
          (sentence) =>
            failingSentences.get(field)?.has(sentence) === true ||
            matchedPlaceholderPhrase(sentence) !== null,
        );

  for (const key of ESTIMATE_PATH_KEYS) {
    const path = candidate.paths[key];
    path.summary = scrub(`paths.${key}.summary`, path.summary);
    if (!path.summary) path.summary = pathFallbackSentence(key, totals[key]);
    path.whyTheseNumbers = scrub(
      `paths.${key}.whyTheseNumbers`,
      path.whyTheseNumbers,
    );
    if (!path.whyTheseNumbers) {
      path.whyTheseNumbers = pathFallbackSentence(key, totals[key]);
    }
    path.crewShape = scrub(`paths.${key}.crewShape`, path.crewShape);
    if (!path.crewShape) path.crewShape = "Crew scope follows the retained line items.";
    path.notIncluded = path.notIncluded
      .map((text, index) => scrub(`paths.${key}.notIncluded[${index}]`, text))
      .filter(Boolean);
  }

  candidate.recommendationReason = scrub(
    "recommendationReason",
    candidate.recommendationReason,
  );
  if (!candidate.recommendationReason) {
    candidate.recommendationReason = pathFallbackSentence(
      candidate.recommendedPath,
      totals[candidate.recommendedPath],
    );
  }

  candidate.warnings = candidate.warnings
    .map((text, index) => scrub(`warnings[${index}]`, text))
    .filter(Boolean);
  candidate.assumptions = candidate.assumptions
    .map((text, index) => scrub(`assumptions[${index}]`, text))
    .filter(Boolean);
  candidate.priceMovers = candidate.priceMovers
    .map((text, index) => scrub(`priceMovers[${index}]`, text))
    .filter(Boolean);
  candidate.terms = candidate.terms
    .map((text, index) => scrub(`terms[${index}]`, text))
    .filter(Boolean);
  return candidate;
}

/**
 * Placeholder violations for an estimate as it stands now. Finalization
 * re-runs this on the finished estimate, because the guard's own report
 * describes the estimate before the scrub and the total-sentence refresh.
 */
export function estimatePlaceholderViolations(
  estimate: GenerateEstimateInput,
): string[] {
  const violations: string[] = [];
  for (const field of proseFields(normalizeThreePathEstimateMoney(estimate))) {
    const matchedPhrase = matchedPlaceholderPhrase(field.text);
    if (matchedPhrase) {
      violations.push(`placeholder: ${field.field} contains "${matchedPhrase}"`);
    }
  }
  return violations;
}

function deterministicFallback(
  estimate: GenerateEstimateInput,
  clientBudget: ClientBudget | null,
): GenerateEstimateInput {
  let candidate = recomputedEstimate(estimate);
  let totals = trueTotals(candidate);
  const initialFits = fittingPaths(totals, clientBudget);
  if (
    clientBudget?.kind === "hard_ceiling" &&
    initialFits.length > 0 &&
    totals.premium > clientBudget.amount
  ) {
    candidate = trimPremiumToHardCap(candidate, clientBudget.amount);
    totals = trueTotals(candidate);
  }

  candidate = scrubFallbackProse(candidate, clientBudget);
  totals = trueTotals(candidate);
  const fits = fittingPaths(totals, clientBudget);
  const recommendedPath = fits[0] ?? "minimum";
  candidate.recommendedPath = recommendedPath;

  // Inversion recovery: G1 requires minimum strictly below right. If
  // minimum has drifted to or above right, best-fit trim Minimum strictly
  // below Right's total. Floor at 0 rather than some sibling total, since
  // nothing sits below Minimum in the ladder; cap at right's total minus 1
  // rather than right's total itself, because G1 requires a strict
  // inequality, not at-or-below. If the floor makes it unreachable
  // (Minimum cannot shed a whole line item without crossing 0, or is
  // already a single line), the inversion is left in place and stays
  // visible in the final gate violations.
  if (totals.minimum >= totals.right) {
    candidate = trimPathToCap(candidate, "minimum", totals.right - 1, 0);
    totals = trueTotals(candidate);
  }

  // Inversion recovery: premium trimming (or the model's own repair edits)
  // can leave premium below right on the client's page. Trim Right with
  // the same best-fit strategy, targeting at or under premium's total, but
  // never push Right down to or below Minimum, that would just swap which
  // ladder rule breaks. If the floor makes it unreachable, the inversion
  // is left in place and stays visible in the final gate violations.
  if (totals.premium < totals.right) {
    candidate = trimPathToCap(candidate, "right", totals.premium, totals.minimum);
    totals = trueTotals(candidate);
  }

  candidate.recommendationReason = fallbackRecommendationReason(
    recommendedPath,
    totals,
    clientBudget,
    fits.length > 0,
    candidate.paths[recommendedPath].summary,
  );
  candidate = scrubFallbackProse(candidate, clientBudget);
  candidate.recommendationReason = fallbackRecommendationReason(
    recommendedPath,
    trueTotals(candidate),
    clientBudget,
    fits.length > 0,
    candidate.paths[recommendedPath].summary,
  );
  return recomputedEstimate(candidate);
}

export async function enforceEstimateBudgetGuard(params: {
  estimate: GenerateEstimateInput;
  clientBudget: ClientBudget | null;
  briefText: string;
  model: string;
  routeLabel: string;
  repairFn?: RepairFn;
}): Promise<{ estimate: GenerateEstimateInput; guard: BudgetGuardReport }> {
  let usage = ZERO_USAGE;
  let repairAttempts = 0;
  let clientBudget: ClientBudget | null = null;
  try {
    const validation = validateClientBudget(params.clientBudget, params.briefText);
    clientBudget = validation.budget;
    const initialGate = gateEstimate(params.estimate, clientBudget);
    if (initialGate.violations.length === 0) {
      return {
        estimate: params.estimate,
        guard: {
          verdict: "clean",
          clientBudget,
          violations: validation.rejection ? [validation.rejection] : [],
          repairAttempts: 0,
          trueTotals: initialGate.trueTotals,
          usage: ZERO_USAGE,
        },
      };
    }

    let estimate = params.estimate;
    let gate = initialGate;

    // Step 0: no client budget and every violation is a G3 claim-honesty or G5
    // placeholder issue (never a G1 ladder issue) -> fix it with the same
    // deterministic sentence-scrub the fallback step uses, at zero model
    // calls. Ladder violations on no-budget briefs still go through the
    // normal model-repair loop below.
    if (
      clientBudget === null &&
      gate.violations.every(
        (violation) =>
          violation.startsWith("claim_honesty:") ||
          violation.startsWith("placeholder:"),
      )
    ) {
      const scrubbed = recomputedEstimate(scrubFallbackProse(estimate, clientBudget));
      const scrubbedGate = gateEstimate(scrubbed, clientBudget);
      if (scrubbedGate.violations.length === 0) {
        return {
          estimate: scrubbed,
          guard: {
            verdict: "repaired",
            clientBudget,
            violations: validation.rejection ? [validation.rejection] : [],
            repairAttempts: 0,
            trueTotals: scrubbedGate.trueTotals,
            usage: ZERO_USAGE,
          },
        };
      }
      // The deterministic scrub did not fully resolve it (edge case). Carry
      // the scrubbed estimate into the normal model-repair loop below rather
      // than discarding the work already done.
      estimate = scrubbed;
      gate = scrubbedGate;
    }

    const repairFn =
      params.repairFn ??
      defaultRepairFn({
        model: params.model,
        routeLabel: params.routeLabel,
        briefText: params.briefText,
      });

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      repairAttempts = attempt;
      const repairInputEstimate = structuredClone(estimate);
      const untouchedRepairInput = structuredClone(repairInputEstimate);
      let rawRepair: RepairResult;
      try {
        rawRepair = await repairFn({
          estimate: repairInputEstimate,
          clientBudget,
          trueTotals: gate.trueTotals,
          violations: gate.violations,
          attempt,
        });
        usage = addUsage(usage, readUsage(rawRepair));
      } catch {
        continue;
      }

      if (JSON.stringify(repairInputEstimate) !== JSON.stringify(untouchedRepairInput)) {
        continue;
      }
      const parsed = repairResultSchema.safeParse(rawRepair);
      if (!parsed.success) continue;
      const repaired = applyRepair(estimate, parsed.data, clientBudget);
      if (repaired === null) continue;
      estimate = repaired;
      gate = gateEstimate(estimate, clientBudget);
      if (gate.violations.length === 0) {
        return {
          estimate,
          guard: {
            verdict: "repaired",
            clientBudget,
            violations: validation.rejection ? [validation.rejection] : [],
            repairAttempts: attempt,
            trueTotals: gate.trueTotals,
            usage,
          },
        };
      }
    }

    estimate = deterministicFallback(estimate, clientBudget);
    gate = gateEstimate(estimate, clientBudget);
    repairAttempts = 2;
    return {
      estimate,
      guard: {
        verdict: "fallback",
        clientBudget,
        violations: [
          ...(validation.rejection ? [validation.rejection] : []),
          ...gate.violations,
        ],
        repairAttempts: 2,
        trueTotals: gate.trueTotals,
        usage,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      estimate: params.estimate,
      guard: {
        verdict: "error",
        clientBudget,
        violations: [`guard_error: ${message}`],
        repairAttempts,
        trueTotals: { minimum: 0, right: 0, premium: 0 },
        usage,
      },
    };
  }
}
