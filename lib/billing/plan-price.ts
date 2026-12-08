/**
 * The Stripe price a plan sells at, in one place, for Checkout and for an
 * in-app plan change alike. Two doors that chose prices separately could let
 * one of them hand the founding price to a workspace that is not a founder.
 */
import type { PlanTierKey } from "@prisma/client";
import { configuredPlanPriceId, isSoldPlanKey, PLAN_CATALOG, type BillingInterval } from "./catalog";
import { foundingCheckoutTerms } from "./founding-price";
import { BillingConfigurationError } from "./stripe";

export interface PlanTierPrices {
  name: string;
  stripePriceIdMonthly: string | null;
  stripePriceIdYearly: string | null;
}

/** A price, plus the First Ignition coupon while the founding price does not exist yet. */
export interface PlanPriceTerms {
  priceId: string;
  coupon?: string;
}

/**
 * The PlanTier row's price for the interval, else the environment's. A
 * founder buying Studio (PRODUCTION) gets the founding price instead, or the
 * list price with the coupon until that price is configured.
 */
export function planPriceTerms(args: {
  planTierKey: PlanTierKey;
  interval: BillingInterval;
  tier: PlanTierPrices;
  founder: boolean;
}): PlanPriceTerms {
  // Read before the sold check narrows the key: the founding price belongs to
  // Studio (PRODUCTION), which is retired, so this stays false while one plan
  // is sold. It is kept so a founding plan back on sale needs no new door.
  const foundingPlan = args.planTierKey === "PRODUCTION";
  // Only the sold plan can be bought. A retired tier's price may still be set
  // in the environment, so it is refused here, where every purchase passes.
  if (!isSoldPlanKey(args.planTierKey)) {
    throw new BillingConfigurationError(
      `${PLAN_CATALOG[args.planTierKey].name} is no longer sold. Choose the ${PLAN_CATALOG.SOLO.name} plan.`,
    );
  }
  const listPriceId =
    (args.interval === "monthly" ? args.tier.stripePriceIdMonthly : args.tier.stripePriceIdYearly) ??
    configuredPlanPriceId(args.planTierKey, args.interval);
  if (!listPriceId) {
    throw new BillingConfigurationError(`${args.tier.name} ${args.interval} billing is not configured.`);
  }
  if (!foundingPlan || !args.founder) return { priceId: listPriceId };
  const terms = foundingCheckoutTerms(args.interval);
  return "priceId" in terms ? { priceId: terms.priceId } : { priceId: listPriceId, coupon: terms.coupon };
}
