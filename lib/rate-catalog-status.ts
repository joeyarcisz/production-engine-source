/**
 * One definition of "this workspace has actually set a rate", used by the
 * onboarding hub to decide whether the setup step is done.
 *
 * A workspace prices from two tables. CatalogItem backs the rate catalog UI
 * and the estimate builder's line items; RateCardEntry backs the AI
 * estimator's prompt context. Either one, once it carries a real number, means
 * the owner has told the product what the company charges.
 *
 * WHAT THIS DOES NOT ANSWER. It does not say whether the AI estimator is
 * pricing on those rates. The estimator prompt reads ONE rate card
 * (getDefaultRateCard) and renders only the priced rows on it, so this total
 * can be positive while the model holds nothing of the customer's: a priced
 * rate catalog and no card, a card holding only POLICY rules, or priced
 * entries on a non-default card. Gating the estimator's banner and its prompt
 * disclaimer on this number is what let the product print "PRICED ON YOUR
 * RATES" over a market-baseline estimate. Ask readEstimatorRateSources
 * (lib/rate-cards.ts) for that; it is computed from the card the prompt is
 * built from.
 *
 * The load-bearing word is PRICED. A row that exists but carries no amount is
 * a placeholder, and counting placeholders is how a setup step congratulates a
 * customer for work nobody did. Two kinds of row are deliberately excluded:
 *
 *   - A CatalogItem at 0. The column is a non-null Int, so "no rate yet" and
 *     "free" are the same stored value, and only a positive number proves an
 *     owner made a pricing decision.
 *   - A RateCardEntry in the POLICY category. Those rows carry rateCents 0 and
 *     exist to render binding rules into the estimator prompt (see
 *     RATE_POLICY_CATEGORY in lib/rate-cards.ts). They are instructions, not
 *     rates, and a workspace holding only policies still has no prices.
 */
import { prisma } from "./prisma";
import { EXAMPLE_ID_PREFIX } from "./example-project";

/** A catalog row counts only when it is switched on and carries an amount. */
export function isPricedCatalogItem(item: {
  baseRateCents: number;
  active: boolean;
}): boolean {
  return item.active && item.baseRateCents > 0;
}

export interface PricedRateCounts {
  /** Active CatalogItem rows carrying a rate above zero. */
  catalogItems: number;
  /** RateCardEntry rows carrying a rate above zero (POLICY rows are 0). */
  rateCardEntries: number;
  /** Total priced rates from both tables. */
  total: number;
}

/**
 * Count the priced rates the current tenant holds. Runs inside the tenant
 * scope, so both counts are already tenant-filtered by the Prisma extension.
 */
export async function countPricedRates(): Promise<PricedRateCounts> {
  const [catalogItems, rateCardEntries] = await Promise.all([
    prisma.catalogItem.count({
      // Example rates do not mean the producer has priced anything.
      where: { active: true, baseRateCents: { gt: 0 }, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
    }),
    prisma.rateCardEntry.count({ where: { rateCents: { gt: 0 } } }),
  ]);
  return {
    catalogItems,
    rateCardEntries,
    total: catalogItems + rateCardEntries,
  };
}

/**
 * True when the workspace has no priced rate anywhere. This is a statement
 * about the workspace, NOT about what the estimator was handed: see the note
 * above and readEstimatorRateSources.
 */
export async function hasNoPricedRates(): Promise<boolean> {
  const counts = await countPricedRates();
  return counts.total === 0;
}
