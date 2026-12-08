/**
 * Burden coefficient computation. Phase 7 v1.
 *
 * "Burden" is the loaded cost of labor: fringes (FICA/FUTA/SUTA), workers
 * comp, and where applicable health & welfare. Indie / commercial film
 * budgets routinely understate cost by 15-25% by treating stated crew and
 * cast rates as the full cost. Burden corrects that.
 *
 * v1 applies a single global rate to AICP categories B (Shooting Crew) and
 * C (Cast / Talent) only. Equipment, travel, locations, post, etc. pass
 * through unburdened. v2 will add per-department workers comp, 1099 vs W-2
 * classification routing, and per-line overrides.
 */

export interface BurdenProfileShape {
  enabled: boolean;
  payrollFringePercent: number;
  workersCompPercent: number;
  healthWelfarePercent: number;
}

export const NULL_BURDEN: BurdenProfileShape = {
  enabled: false,
  payrollFringePercent: 0,
  workersCompPercent: 0,
  healthWelfarePercent: 0,
};

/** AICP categories that carry payroll burden in v1. */
const BURDENABLE_CATEGORIES = new Set(["B", "C"]);

/**
 * Effective burden percent for a given AICP category. Returns 0 when the
 * profile is disabled or the category doesn't carry payroll burden.
 */
function effectiveBurdenPercent(
  profile: BurdenProfileShape | null | undefined,
  categoryCode: string,
): number {
  if (!profile || !profile.enabled) return 0;
  if (!BURDENABLE_CATEGORIES.has(categoryCode)) return 0;
  return (
    profile.payrollFringePercent +
    profile.workersCompPercent +
    profile.healthWelfarePercent
  );
}

/**
 * Compute the burden amount on top of a base cost for a given category.
 * Returns 0 when burden doesn't apply.
 */
export function burdenAmount(
  baseAmount: number,
  profile: BurdenProfileShape | null | undefined,
  categoryCode: string,
): number {
  const percent = effectiveBurdenPercent(profile, categoryCode);
  if (percent <= 0) return 0;
  return Math.round(baseAmount * (percent / 100));
}

