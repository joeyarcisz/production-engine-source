/**
 * Which plan tier first includes each paid feature. Pure, with no database
 * import, so the public pricing card states the same gates that
 * lib/billing/plan-features.ts enforces.
 *
 * The one plan sold (SOLO) includes every feature. The retired tiers rank
 * above it, so workspaces still on them keep every feature too.
 */
import type { PlanTierKey } from "@prisma/client";

export type PlanFeature = "quickbooks" | "bankFeed" | "connector";

/** Cheapest plan that includes each feature. */
export const MINIMUM_TIER: Readonly<Record<PlanFeature, PlanTierKey>> = {
  quickbooks: "SOLO",
  bankFeed: "SOLO",
  connector: "SOLO",
};

export const TIER_RANK: Readonly<Record<PlanTierKey, number>> = {
  FREE: 0,
  SOLO: 1,
  STUDIO: 2,
  PRODUCTION: 3,
  AGENCY: 4,
};

/** The cheapest plan that includes a feature, for public copy that names it. */
export function minimumPlanTier(feature: PlanFeature): PlanTierKey {
  return MINIMUM_TIER[feature];
}

/** Whether a tier carries a feature, before status, payment or comp rules apply. */
export function tierIncludes(tier: PlanTierKey, feature: PlanFeature): boolean {
  return TIER_RANK[tier] >= TIER_RANK[MINIMUM_TIER[feature]];
}
