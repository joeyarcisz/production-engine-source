/**
 * Season-level (showrunner) budget rollup.
 *
 * Implements the math from Jeremy Davis's `REE_BattleReady_121525.xlsx` Top
 * Sheet (verified visually 2026-04-24). The showrunner sheet sits ABOVE the
 * existing per-project (producer) budget, it aggregates per-episode actuals
 * and feeds the 50/50 underrun split that becomes the season's distribution
 * boost + GP reinforcement. See `project_showrunner_budget_formula` memory
 * for the full Excel structure + tab map.
 *
 * Money is in CENTS throughout (project convention: Prisma money fields are
 * integer cents). Converting to dollars happens at the UI boundary.
 */

/** A unit on the season top sheet. Each row is one of these kinds. */
export type SeasonUnitKind =
  | "episode" // full 50/50 underrun split → boosting + remainder
  | "plus" // bonus content; underrun flows 100% to remainder, none to boosting
  | "boost" // post-shoot distribution row; receives from the boosting pool
  | "influencer"; // post-shoot influencer row; receives from the boosting pool

export interface SeasonUnitInput {
  kind: SeasonUnitKind;
  /** Display label like "EP01_FL" or "Plus1.1". */
  label?: string;
  /** Budget in cents. Null for boost/influencer rows that only receive. */
  budgetCents: number | null;
  /** Actualized spend in cents. Null while the unit hasn't actualized yet. */
  actualsCents: number | null;
}

export interface SeasonUnitComputed {
  kind: SeasonUnitKind;
  label?: string;
  budgetCents: number | null;
  actualsCents: number | null;
  /** Budget − actuals, floored at 0. Null if either input is null. */
  underrunCents: number | null;
  /** 50% of underrun for "episode" kind, 0 for "plus". */
  boostingCents: number;
  /** 50% of underrun for "episode", 100% for "plus", 0 otherwise. */
  remainderCents: number;
  /**
   * Additional GP as an integer percentage (rounded). null when there's no
   * meaningful denominator (no budget or no actuals yet, or non-episode kind).
   */
  gpPct: number | null;
}

/**
 * Compute one row of the season top sheet.
 *
 * Verified against EP01–EP08 from Jeremy's Excel:
 *   EP02 (episode, $23,000 → $19,415 actuals) → boosting/remainder $1,792.50
 *     each, GP 8% (Math.round(7.79) = 8) ✓
 *   EP03 (episode, $22,340 → $19,615) → $1,362.50 each, GP 6% ✓
 *   Plus1.2 (plus, $5,230 → $4,330) → boosting $0, remainder $900.00 ✓
 *
 * Note on rounding: Excel's GP column rounds inconsistently across rows
 * (likely formula-level vs cell-format quirks in the source workbook). We
 * use `Math.round(remainder / budget * 100)` which agrees with most rows.
 * If Joey needs strict per-row Excel parity, expose the unrounded fraction
 * and round in the UI.
 */
export function computeSeasonUnit(input: SeasonUnitInput): SeasonUnitComputed {
  const { kind, label, budgetCents, actualsCents } = input;

  if (
    budgetCents === null ||
    actualsCents === null ||
    (kind !== "episode" && kind !== "plus")
  ) {
    return {
      kind,
      label,
      budgetCents,
      actualsCents,
      underrunCents: null,
      boostingCents: 0,
      remainderCents: 0,
      gpPct: null,
    };
  }

  const underrunCents = Math.max(0, budgetCents - actualsCents);

  if (kind === "plus") {
    return {
      kind,
      label,
      budgetCents,
      actualsCents,
      underrunCents,
      boostingCents: 0,
      remainderCents: underrunCents,
      gpPct: null,
    };
  }

  // episode kind: 50/50 split. Boosting takes the rounded half, remainder
  // gets the leftover so cents always reconcile (no half-penny drift).
  const boostingCents = Math.round(underrunCents * 0.5);
  const remainderCents = underrunCents - boostingCents;
  const gpPct =
    budgetCents > 0
      ? Math.round((remainderCents / budgetCents) * 100)
      : 0;

  return {
    kind,
    label,
    budgetCents,
    actualsCents,
    underrunCents,
    boostingCents,
    remainderCents,
    gpPct,
  };
}

export interface SeasonRollup {
  units: SeasonUnitComputed[];
  totalBudgetCents: number;
  totalActualsCents: number;
  /** Sum of boosting across all rows. Auto-feeds the season's BOOSTING line. */
  totalBoostingCents: number;
  /** Sum of remainder across all rows. Becomes additional GP for the season. */
  totalRemainderCents: number;
  /**
   * Average GP across rows that have a numeric GP (excludes plus/boost/
   * influencer rows and any episodes without actuals yet). Matches Excel's
   * `=AVERAGE(G2:G17)` semantics: blanks are excluded from the average.
   * Integer percentage. Null when no episodes have actualized.
   */
  averageEpisodeGpPct: number | null;
}

/** Roll up the entire season top sheet from a list of unit inputs. */
export function computeSeasonRollup(
  inputs: readonly SeasonUnitInput[],
): SeasonRollup {
  const units = inputs.map(computeSeasonUnit);

  let totalBudgetCents = 0;
  let totalActualsCents = 0;
  let totalBoostingCents = 0;
  let totalRemainderCents = 0;
  let gpSum = 0;
  let gpCount = 0;

  for (const u of units) {
    if (u.budgetCents !== null) totalBudgetCents += u.budgetCents;
    if (u.actualsCents !== null) totalActualsCents += u.actualsCents;
    totalBoostingCents += u.boostingCents;
    totalRemainderCents += u.remainderCents;
    if (u.gpPct !== null) {
      gpSum += u.gpPct;
      gpCount += 1;
    }
  }

  return {
    units,
    totalBudgetCents,
    totalActualsCents,
    totalBoostingCents,
    totalRemainderCents,
    averageEpisodeGpPct:
      gpCount > 0 ? Math.round(gpSum / gpCount) : null,
  };
}
