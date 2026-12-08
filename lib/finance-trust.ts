/**
 * Finance data-trust guardrails.
 *
 * Financials surfaces must never present a calculated margin, target
 * comparison, profitability, or "health" badge unless the underlying data is
 * real, explicitly configured, and traceable. These pure predicates are the
 * single place those rules live so every surface and every test enforces the
 * same bar. No surface should re-derive a margin verdict inline.
 *
 * The rules (binary, no interpretation, no fabricated defaults):
 *   1. No margin without real revenue AND real expenses.
 *   2. No target comparison without an explicit, positive, configured target.
 *   3. No health / status badge without a real, documented calculation source.
 *   4. A configured-but-zero target counts as NOT configured (0% is the unset
 *      default a producer never chose, not a real goal).
 *
 * Historical context: the portfolio margin chip used to score every project
 * against a hardcoded 25% line whenever no target was set, manufacturing a
 * confident "On target" / "Below target" verdict from a magic number. That is
 * the exact class of fake financial intelligence these guardrails forbid.
 */

export interface MarginTrustInputs {
  /**
   * True only when revenue is a real signed / contracted / invoiced number,
   * not an estimate, a quote, or a placeholder.
   */
  hasRealRevenue: boolean;
  /**
   * True only when expenses are real recorded actuals (paid ledger entries,
   * posted bills), not budget estimates, burden coefficients, or seed data.
   */
  hasRealExpenses: boolean;
}

/** Rule 1: a margin number may be COMPUTED only with real revenue AND real expenses. */
export function canComputeMargin(inputs: MarginTrustInputs): boolean {
  return inputs.hasRealRevenue === true && inputs.hasRealExpenses === true;
}

/**
 * Rule 2 + 4: an explicit, positive, user-configured target margin is required
 * to compare a project against a target. Null, undefined, NaN, and 0 all mean
 * "no target configured" and must never trigger a target comparison.
 */
export function hasConfiguredTargetMargin(
  targetMarginPercent: number | null | undefined
): targetMarginPercent is number {
  return (
    typeof targetMarginPercent === "number" &&
    Number.isFinite(targetMarginPercent) &&
    targetMarginPercent > 0
  );
}

export type MarginBadge = "on_target" | "below_target" | "negative" | null;

/**
 * Rule 3: the ONLY health badge a Financials surface may render.
 *
 * Returns null (render no badge) unless a real margin is computable from real
 * revenue and real expenses. A genuinely negative real margin is always
 * reportable (a real loss is real information). "On target" / "Below target"
 * additionally require an explicit configured target; without one we return
 * null rather than inventing a threshold.
 */
export function marginHealthBadge(input: {
  hasRealRevenue: boolean;
  hasRealExpenses: boolean;
  realMarginPercent: number | null;
  targetMarginPercent: number | null;
}): MarginBadge {
  if (!canComputeMargin(input)) return null;
  if (input.realMarginPercent == null || !Number.isFinite(input.realMarginPercent)) {
    return null;
  }
  if (input.realMarginPercent < 0) return "negative";
  if (!hasConfiguredTargetMargin(input.targetMarginPercent)) return null;
  return input.realMarginPercent >= (input.targetMarginPercent as number)
    ? "on_target"
    : "below_target";
}
