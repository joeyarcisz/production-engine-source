/**
 * The auto-renewal terms plan Checkout shows above its pay button.
 *
 * Stripe's order summary states the recurring price, but nothing on the page
 * said the plan renews by itself or how to stop it. A subscription sold with
 * automatic renewal has to say so where the customer agrees to pay, along with
 * how to cancel, and the dollar figure stays Stripe's own so the two can never
 * disagree. Free of server imports so tests can read it.
 */
import type { BillingInterval } from "./catalog";

/** Stripe's limit for Checkout's custom submit text. */
export const CHECKOUT_CUSTOM_TEXT_MAX = 1200;

export function renewalTerms(interval: BillingInterval, trialCarriesOver: boolean): string {
  const period = interval === "monthly" ? "month" : "year";
  const opening = trialCarriesOver
    ? `Nothing is charged today. The first charge is made when your free trial ends, and after that the plan renews automatically every ${period} until you cancel.`
    : `The plan renews automatically every ${period} until you cancel.`;
  return `${opening} Cancel anytime from Plan & Billing in Production Engine. The plan stays on to the end of the ${period} already paid for.`;
}
