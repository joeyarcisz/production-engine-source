/**
 * What a founder pays for Studio: $199 a month for life, or $1,990 a year.
 *
 * Founders used to check out at list price with the First Ignition coupon (50%
 * off, forever). Half of $399 is $199.50, not the $199 every page promises, and
 * a coupon on the subscription also halves extra seats and follows a founder
 * who switches to Company in the billing portal. A dedicated Stripe price on
 * the Studio product says $199 exactly, bills extra seats at their own price,
 * and stays behind if the founder changes plan. A future change to Studio's
 * list price cannot touch it.
 *
 * The prices are created by scripts/stripe-portal-floors.ts and reach the app
 * as STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY and _YEARLY. Until they are set,
 * Checkout keeps using the coupon, so merging this changes nothing on its own.
 */
import type { BillingInterval } from "./catalog";
import { firstIgnitionId } from "./founding";
import { BillingConfigurationError } from "./stripe";

const FOUNDING_PRICE_ENV: Readonly<Record<BillingInterval, string>> = {
  monthly: "STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY",
  yearly: "STRIPE_PRICE_STUDIO_FOUNDING_YEARLY",
};

export function configuredFoundingPriceId(interval: BillingInterval): string | null {
  return process.env[FOUNDING_PRICE_ENV[interval]]?.trim() || null;
}

/** A founding price is Studio, whichever interval. */
export function isConfiguredFoundingPriceId(priceId: string): boolean {
  return (
    priceId === configuredFoundingPriceId("monthly") || priceId === configuredFoundingPriceId("yearly")
  );
}

export type FoundingCheckoutTerms = { priceId: string } | { coupon: string };

/** How a founder's Studio Checkout is priced: the founding price when it exists, else the coupon. */
export function foundingCheckoutTerms(interval: BillingInterval): FoundingCheckoutTerms {
  const priceId = configuredFoundingPriceId(interval);
  if (priceId) return { priceId };
  const coupon = firstIgnitionId();
  if (coupon) return { coupon };
  throw new BillingConfigurationError("The founding Studio price is not configured.");
}
