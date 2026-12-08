export type BudgetTier = "under_100k" | "100k_to_300k" | "300k_to_1m" | "over_1m" | "unknown";

export function deriveBudgetTier(input: { budgetLow: number | null; budgetHigh: number | null }): BudgetTier {
  const anchor = input.budgetHigh ?? input.budgetLow;
  if (anchor === null) return "unknown";
  if (anchor < 100_000) return "under_100k";
  if (anchor < 300_000) return "100k_to_300k";
  if (anchor < 1_000_000) return "300k_to_1m";
  return "over_1m";
}

export const CADENCE_BY_TIER: Record<BudgetTier, string> = {
  under_100k: "Running actuals + live EFC",
  "100k_to_300k": "Structured EFC at award, pre-shoot, mid-production, pre-wrap",
  "300k_to_1m": "Weekly cost report expected",
  over_1m: "Dedicated accounting support + recurring EFC review",
  unknown: "Set budget range to unlock cadence guidance",
};

export function recommendedCadence(tier: BudgetTier): string {
  return CADENCE_BY_TIER[tier];
}
