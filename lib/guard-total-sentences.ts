import { formatEstimateDollars } from "./estimate-money";
import {
  ESTIMATE_PATH_KEYS,
  type EstimatePathKey,
  type GenerateEstimateInput,
} from "./estimator-tools";

// The sentence shapes written by fallbackRecommendationReason and the path
// summary fallback in lib/estimator-budget-guard.ts. Change them together.
const GUARD_AMOUNT = String.raw`(?:\$\d{1,3}(?:,\d{3})*(?:\.\d+)?|\$\d+(?:\.\d+)?|the amount shown)`;
const GUARD_TOTAL_SENTENCE_RE = new RegExp(
  String.raw`The (Minimum|Right|Premium) path totals ${GUARD_AMOUNT}` +
    String.raw`(?:` +
    String.raw`, (?:matches|leaves ${GUARD_AMOUNT} below|carries a budget overage of ${GUARD_AMOUNT} against) your (\$[\d,]+) (budget target|budget cap)` +
    String.raw`| against your (\$[\d,]+) (budget target|budget cap), with a budget gap of ${GUARD_AMOUNT}` +
    String.raw`)?`,
  "g",
);

/**
 * Re-state the guard's own total sentences against the FINAL totals.
 *
 * The fallback sentences above ("The Right path totals $40,700, carries a
 * budget overage of $700 against your $40,000 budget target, ...") are written
 * from the totals the guard saw. Finalization then scrubs ungrounded lines,
 * repairs guardrails and recomputes money, so the path total can move after
 * the sentence is written. The stale figure was then refused as a dishonest
 * claim (anchor_claim_honesty) or, when no final value matched it, replaced
 * with "the amount shown" and refused as a placeholder. Both refusals were
 * about our own sentence, never the model's, and cost the visitor the whole
 * estimate: the benchmark saw it on most briefs with a stated budget.
 *
 * Only sentences in the guard's exact template are touched, so model prose
 * that makes a wrong claim is still caught by the honesty check.
 */
export function refreshGuardTotalSentences(
  estimate: GenerateEstimateInput,
  totals: Record<EstimatePathKey, number>,
): GenerateEstimateInput {
  const refresh = (text: string): string =>
    text.replace(
      GUARD_TOTAL_SENTENCE_RE,
      (_match, label: string, relBudget?: string, relLabel?: string, gapBudget?: string, gapLabel?: string) => {
        const total = totals[label.toLowerCase() as EstimatePathKey];
        const head = `The ${label} path totals ${formatEstimateDollars(total)}`;
        if (gapBudget && gapLabel) {
          const budget = Number(gapBudget.replace(/[$,]/g, ""));
          return `${head} against your ${gapBudget} ${gapLabel}, with a budget gap of ${formatEstimateDollars(Math.max(0, total - budget))}`;
        }
        if (relBudget && relLabel) {
          const difference = Number(relBudget.replace(/[$,]/g, "")) - total;
          const relationship =
            Math.abs(difference) <= 1
              ? `matches your ${relBudget} ${relLabel}`
              : difference > 0
                ? `leaves ${formatEstimateDollars(difference)} below your ${relBudget} ${relLabel}`
                : `carries a budget overage of ${formatEstimateDollars(Math.abs(difference))} against your ${relBudget} ${relLabel}`;
          return `${head}, ${relationship}`;
        }
        return head;
      },
    );
  const next = structuredClone(estimate);
  next.recommendationReason = refresh(next.recommendationReason);
  for (const key of ESTIMATE_PATH_KEYS) {
    next.paths[key].summary = refresh(next.paths[key].summary);
    next.paths[key].whyTheseNumbers = refresh(next.paths[key].whyTheseNumbers);
  }
  return next;
}
