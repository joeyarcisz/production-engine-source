import {
  estimatePlaceholderViolations,
  type BudgetGuardReport,
} from "./estimator-budget-guard";
import {
  runBehaviorChecks,
  type BehaviorCheckResult,
} from "./estimator-behavior-checks";
import {
  estimateGrandTotal,
  normalizeEstimateMoney,
  normalizeThreePathEstimateMoney,
  threePathGrandTotals,
  type EstimateMoneyLineItem,
} from "./estimate-money";
import type {
  EstimatePathKey,
  GenerateEstimateInput,
} from "./estimator-tools";
import {
  applyProjectEngineEstimateGuardrails,
  type ProjectEngineEstimateGuardrailResult,
} from "./project-engine-estimate-guardrails";
import { normalizeLineProvenance } from "./estimate-provenance-normalize";
import { refreshGuardTotalSentences } from "./guard-total-sentences";
import {
  assessSyntheticEstimateLine,
  type ScenarioEstimateRangeData,
  type ScenarioEstimateRangeLineItem,
} from "./scenario-estimate-reconciliation";
import type { GlmEngagementPosture } from "./glm-engagement";

const PATH_KEYS: EstimatePathKey[] = ["minimum", "right", "premium"];
const TARGET_BAND_PROSE_RE =
  /\b(?:selected\s+)?scenario\s+target\s+range\b|\bauthoritative\s+total\s+target\b|\brange[-\s]?fill\b/i;

export type EstimateIntegrityStatus =
  | "reviewed"
  | "fallback_reviewed"
  | "review_required";

/**
 * Who is on the other end of this estimate, which decides what a flagged line
 * costs and therefore whether it should stop the estimate.
 *
 * "producer"   - a producer is present and the output becomes a client-facing
 *                document. Every blocking check blocks. An unsourced rate must
 *                never be laundered into something that looks approved, and a
 *                flagged line has someone who can actually resolve it. This is
 *                the default, and the behavior
 *                tests/platform/estimate-integrity-contract.test.ts pins.
 *
 * "self_serve" - the public marketing estimator. There is no tenant rate card
 *                to match against, no client document, and nobody to hand a
 *                review to. A block here does not protect anyone; it destroys
 *                an otherwise-usable estimate and shows a visitor a failure.
 *                On 2026-08-06 that took the public funnel's primary CTA down:
 *                first on unlabelled provenance, then on a guardrail that had
 *                ALREADY repaired the estimate before demanding review.
 *
 * What "self_serve" relaxes is narrow and specific:
 *   - an unsourced line is labelled and disclosed instead of blocking
 *     (see lib/estimate-provenance-normalize.ts)
 *   - a guardrail violation blocks unless the guardrail already repaired the
 *     estimate itself (see SELF_REPAIRING_GUARDRAILS)
 *
 * What it does NOT relax: every behavior check in BLOCKING_CHECKS, the budget
 * guard, and any guardrail that DETECTED a defect without fixing it. Those
 * mean the number is wrong, and a wrong number is worse than no estimate on
 * any surface.
 */
export type EstimateReviewSurface = "producer" | "self_serve";

/**
 * What to do with a line the model left without a rate source.
 *
 * "label" marks it an estimator assumption, drops its confidence to low and
 * names it in warnings (lib/estimate-provenance-normalize.ts). "block" refuses
 * the whole estimate. Omitted, it follows the surface: self_serve labels,
 * producer blocks. The app estimator passes "label" explicitly: blocking there
 * threw away a whole priced estimate over one unlabelled location fee, and the
 * producer reviews every line on the saved estimate anyway.
 */
export type UnsourcedLinePolicy = "label" | "block";

/**
 * Guardrail violations that repair the estimate before they flag it.
 *
 * `inferred_named_owner_labor` clears `isOwnerLabor`, strips the inferred name
 * from the line and its notes, and appends its message to client-facing
 * `warnings`, ALL before recording the violation. By the time it is reported,
 * the estimate is already corrected and the correction is already disclosed.
 * On the producer surface the flag still earns a look, because the rate may
 * have been sized as principal labor. On a self-serve estimate there is no one
 * to look, the correction stands, and the warning tells the visitor what
 * happened.
 *
 * `duplicate_production_fee_lines` and `post_only_contains_production_lines`
 * are deliberately NOT here. Both DETECT a defect and leave it in place, so the
 * total is wrong until a human fixes it. They block on every surface.
 */
const SELF_REPAIRING_GUARDRAILS = new Set(["inferred_named_owner_labor"]);

/**
 * The guardrail violations that must stop this estimate on this surface.
 * Empty means the guardrail's findings are disclosed but not blocking.
 */
function blockingGuardrailIds(
  result: ProjectEngineEstimateGuardrailResult,
  surface: EstimateReviewSurface,
): string[] {
  if (!result.reviewRequired) return [];
  const ids = result.violations
    .filter((violation) => violation.severity === "review_required")
    .map((violation) => violation.id);
  if (surface === "producer") return ids;
  return ids.filter((id) => !SELF_REPAIRING_GUARDRAILS.has(id));
}

export type EstimateIntegrityDiagnostics = {
  schemaVersion: "estimate-integrity.v1";
  finalizer: "finalizeEstimateIntegrity";
  routeLabel: string;
  status: EstimateIntegrityStatus;
  removedSyntheticLineCount: number;
  removedTargetProseCount: number;
  guardrails: Record<string, ProjectEngineEstimateGuardrailResult>;
  behaviorChecks: BehaviorCheckResult[];
  provenance: {
    lineCount: number;
    groundedLineCount: number;
    assumptionLineCount: number;
  };
  totals: Record<string, number>;
  budgetGuard: Pick<
    BudgetGuardReport,
    "verdict" | "violations" | "repairAttempts" | "trueTotals"
  > | null;
  blockingReasons: string[];
};

export type FinalizedThreePathEstimate = GenerateEstimateInput & {
  integrity: EstimateIntegrityDiagnostics;
};

type SingleEstimateLike = ScenarioEstimateRangeData & {
  [key: string]: unknown;
};

export type FinalizedSingleEstimate<T extends SingleEstimateLike> = T & {
  integrity: EstimateIntegrityDiagnostics;
};

export class EstimateIntegrityError extends Error {
  readonly diagnostics: EstimateIntegrityDiagnostics;
  /**
   * Model tokens already spent producing the refused estimate, attached by
   * the generator so a caller that meters cost does not book a refusal as
   * free.
   */
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };

  constructor(diagnostics: EstimateIntegrityDiagnostics) {
    super(`Estimate integrity review required: ${diagnostics.blockingReasons.join("; ")}`);
    this.name = "EstimateIntegrityError";
    this.diagnostics = diagnostics;
  }
}

function stripUngroundedSyntheticLines<T extends ScenarioEstimateRangeLineItem>(
  lines: T[],
  authoritativeSourceText: string,
): { lines: T[]; removed: number } {
  const kept = lines.filter(
    (line) =>
      !assessSyntheticEstimateLine({ line, authoritativeSourceText })
        .ungroundedSynthetic,
  );
  return { lines: kept, removed: lines.length - kept.length };
}

function stripTargetProse(values: string[]): { values: string[]; removed: number } {
  const kept = values.filter((value) => !TARGET_BAND_PROSE_RE.test(value));
  return { values: kept, removed: values.length - kept.length };
}

function scrubScenario(
  scenario: ScenarioEstimateRangeData,
  authoritativeSourceText: string,
): { removedLines: number; removedProse: number } {
  const lines = stripUngroundedSyntheticLines(
    scenario.lineItems,
    authoritativeSourceText,
  );
  const warnings = stripTargetProse(scenario.warnings);
  const assumptions = stripTargetProse(scenario.assumptions);
  scenario.lineItems = lines.lines;
  scenario.warnings = warnings.values;
  scenario.assumptions = assumptions.values;
  let removedProse = warnings.removed + assumptions.removed;
  scenario.lineItems = scenario.lineItems.map((line) => {
    if (!line.notes || !TARGET_BAND_PROSE_RE.test(line.notes)) return line;
    removedProse += 1;
    return { ...line, notes: null };
  });
  return { removedLines: lines.removed, removedProse };
}

function provenanceDiagnostics(lines: ScenarioEstimateRangeLineItem[]) {
  const groundedLineCount = lines.filter(
    (line) => Boolean(line.rateBasis?.trim()) && Boolean(line.sourceClass?.trim()),
  ).length;
  return {
    lineCount: lines.length,
    groundedLineCount,
    assumptionLineCount: lines.filter(
      (line) => line.sourceClass === "estimator_assumption",
    ).length,
  };
}

function budgetDiagnostics(report?: BudgetGuardReport | null) {
  if (!report) return null;
  return {
    verdict: report.verdict,
    violations: report.violations,
    repairAttempts: report.repairAttempts,
    trueTotals: report.trueTotals,
  };
}

const BLOCKING_CHECKS = new Set([
  "three_paths_priced",
  "paths_distinct_scope",
  "paths_ordered",
  "provenance_coverage",
  "money_consistency",
  "anchor_compliance",
  "anchor_claim_honesty",
  "path_self_consistency",
  "no_synthetic_range_lines",
  "no_target_band_prose",
]);

function unresolvedBudgetViolations(report?: BudgetGuardReport | null): string[] {
  if (!report) return [];
  if (report.verdict === "error") return report.violations;
  return report.violations.filter(
    (violation) => !violation.startsWith("extraction_rejected:"),
  );
}

export function finalizeEstimateIntegrity(args: {
  estimate: GenerateEstimateInput;
  authoritativeSourceText: string;
  workingSourceText?: string;
  routeLabel: string;
  budgetGuard?: BudgetGuardReport | null;
  glmEngagementPosture?: GlmEngagementPosture;
  enforcePublishable?: boolean;
  reviewSurface?: EstimateReviewSurface;
  unsourcedLines?: UnsourcedLinePolicy;
}): FinalizedThreePathEstimate;
export function finalizeEstimateIntegrity<T extends SingleEstimateLike>(args: {
  estimate: T;
  authoritativeSourceText: string;
  workingSourceText?: string;
  routeLabel: string;
  scenarioLabel?: string;
  glmEngagementPosture?: GlmEngagementPosture;
  enforcePublishable?: boolean;
  reviewSurface?: EstimateReviewSurface;
  unsourcedLines?: UnsourcedLinePolicy;
}): FinalizedSingleEstimate<T>;
export function finalizeEstimateIntegrity<T extends SingleEstimateLike>(args: {
  estimate: GenerateEstimateInput | T;
  authoritativeSourceText: string;
  workingSourceText?: string;
  routeLabel: string;
  scenarioLabel?: string;
  budgetGuard?: BudgetGuardReport | null;
  glmEngagementPosture?: GlmEngagementPosture;
  enforcePublishable?: boolean;
  reviewSurface?: EstimateReviewSurface;
  unsourcedLines?: UnsourcedLinePolicy;
}): FinalizedThreePathEstimate | FinalizedSingleEstimate<T> {
  const enforcePublishable = args.enforcePublishable ?? true;
  const reviewSurface = args.reviewSurface ?? "producer";
  const labelUnsourced =
    (args.unsourcedLines ??
      (reviewSurface === "self_serve" ? "label" : "block")) === "label";
  const workingSourceText = args.workingSourceText ?? args.authoritativeSourceText;

  if ("paths" in args.estimate) {
    let estimate = structuredClone(args.estimate) as GenerateEstimateInput;
    const guardrails: Record<string, ProjectEngineEstimateGuardrailResult> = {};
    let removedSyntheticLineCount = 0;
    let removedTargetProseCount = 0;

    for (const key of PATH_KEYS) {
      const scenario: ScenarioEstimateRangeData = {
        lineItems: estimate.paths[key].lineItems,
        warnings: estimate.warnings,
        assumptions: estimate.assumptions,
      };
      const scrubbed = scrubScenario(scenario, args.authoritativeSourceText);
      removedSyntheticLineCount += scrubbed.removedLines;
      removedTargetProseCount += scrubbed.removedProse;
      guardrails[key] = applyProjectEngineEstimateGuardrails({
        estimateData: scenario,
        authoritativeSourceText: args.authoritativeSourceText,
        workingSourceText,
        scenarioLabel: key,
        glmEngagementPosture: args.glmEngagementPosture,
      });
      estimate.paths[key].lineItems = scenario.lineItems;
      estimate.warnings = scenario.warnings;
      estimate.assumptions = scenario.assumptions;
    }

    // The guard wrote its total sentences before the scrub and guardrails
    // above could move a path total. Re-state them against the totals this
    // estimate will actually carry, BEFORE money normalization, which would
    // otherwise read a stale figure as untraceable and blank it.
    estimate = refreshGuardTotalSentences(
      estimate,
      threePathGrandTotals(normalizeThreePathEstimateMoney(structuredClone(estimate))),
    );
    estimate = normalizeThreePathEstimateMoney(estimate);
    // On a self-serve surface, label unsourced lines and disclose them BEFORE
    // the behavior checks read them. See ProvenancePolicy: on the producer
    // surface this stays "block" and an unsourced line still stops the
    // estimate.
    if (labelUnsourced) {
      estimate.warnings = normalizeLineProvenance(
        PATH_KEYS.flatMap((key) => estimate.paths[key].lineItems),
        estimate.warnings,
      ).warnings;
    }
    const expectations = {
      authoritativeSourceText: args.authoritativeSourceText,
      ...(args.budgetGuard?.clientBudget
        ? {
            statedBudget: args.budgetGuard.clientBudget.amount,
            hardCeiling: args.budgetGuard.clientBudget.kind === "hard_ceiling",
          }
        : {}),
    };
    const behaviorChecks = runBehaviorChecks(estimate, expectations);
    const allLines = PATH_KEYS.flatMap((key) => estimate.paths[key].lineItems);
    const provenance = provenanceDiagnostics(allLines);
    const blockingReasons = [
      ...behaviorChecks
        .filter((check) => BLOCKING_CHECKS.has(check.id) && !check.passed)
        .map((check) => `${check.id}: ${check.detail}`),
      // Name the violations that forced review. "deterministic guardrail
      // review required" on its own says a gate fired but not which one, so
      // the platform log cannot tell you what to fix without a reproduction.
      ...Object.entries(guardrails)
        .map(([key, result]) => ({
          key,
          ids: blockingGuardrailIds(result, reviewSurface),
        }))
        .filter(({ ids }) => ids.length > 0)
        .map(
          ({ key, ids }) =>
            `${key}: deterministic guardrail review required (${ids.join(", ")})`,
        ),
      // The guard's placeholder findings describe the estimate before the
      // refresh above rewrote its total sentences, so judge placeholders on
      // the finished estimate instead of trusting the stale report.
      ...unresolvedBudgetViolations(args.budgetGuard)
        .filter((violation) => !violation.startsWith("placeholder:"))
        .concat(args.budgetGuard ? estimatePlaceholderViolations(structuredClone(estimate)) : [])
        .map((violation) => `budget_guard: ${violation}`),
    ];
    const diagnostics: EstimateIntegrityDiagnostics = {
      schemaVersion: "estimate-integrity.v1",
      finalizer: "finalizeEstimateIntegrity",
      routeLabel: args.routeLabel,
      status:
        blockingReasons.length > 0
          ? "review_required"
          : args.budgetGuard?.verdict === "fallback"
            ? "fallback_reviewed"
            : "reviewed",
      removedSyntheticLineCount,
      removedTargetProseCount,
      guardrails,
      behaviorChecks,
      provenance,
      totals: threePathGrandTotals(estimate),
      budgetGuard: budgetDiagnostics(args.budgetGuard),
      blockingReasons,
    };
    if (enforcePublishable && blockingReasons.length > 0) {
      throw new EstimateIntegrityError(diagnostics);
    }
    return { ...estimate, integrity: diagnostics };
  }

  const estimate = structuredClone(args.estimate) as T;
  const scrubbed = scrubScenario(estimate, args.authoritativeSourceText);
  const guardrail = applyProjectEngineEstimateGuardrails({
    estimateData: estimate,
    authoritativeSourceText: args.authoritativeSourceText,
    workingSourceText,
    scenarioLabel: args.scenarioLabel ?? "single",
    glmEngagementPosture: args.glmEngagementPosture,
  });
  const normalized = normalizeEstimateMoney({
    ...estimate,
    lineItems: estimate.lineItems as EstimateMoneyLineItem[],
  }) as T;
  // Same policy as the three-path branch above, so a single scenario and a
  // three-path estimate treat provenance identically.
  if (labelUnsourced) {
    normalized.warnings = normalizeLineProvenance(
      normalized.lineItems,
      normalized.warnings,
    ).warnings;
  }
  const provenance = provenanceDiagnostics(normalized.lineItems);
  const singleGuardrailIds = blockingGuardrailIds(guardrail, reviewSurface);
  const blockingReasons = [
    ...(singleGuardrailIds.length > 0
      ? [
          `deterministic guardrail review required (${singleGuardrailIds.join(", ")})`,
        ]
      : []),
    ...(provenance.groundedLineCount === provenance.lineCount
      ? []
      : ["provenance_coverage: one or more lines lack rateBasis/sourceClass"]),
  ];
  const diagnostics: EstimateIntegrityDiagnostics = {
    schemaVersion: "estimate-integrity.v1",
    finalizer: "finalizeEstimateIntegrity",
    routeLabel: args.routeLabel,
    status: blockingReasons.length > 0 ? "review_required" : "reviewed",
    removedSyntheticLineCount: scrubbed.removedLines,
    removedTargetProseCount: scrubbed.removedProse,
    guardrails: { [args.scenarioLabel ?? "single"]: guardrail },
    behaviorChecks: [],
    provenance,
    totals: { [args.scenarioLabel ?? "single"]: estimateGrandTotal(normalized.lineItems) },
    budgetGuard: null,
    blockingReasons,
  };
  if (enforcePublishable && blockingReasons.length > 0) {
    throw new EstimateIntegrityError(diagnostics);
  }
  return { ...normalized, integrity: diagnostics };
}
