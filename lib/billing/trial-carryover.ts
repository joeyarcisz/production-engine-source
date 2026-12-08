/**
 * Free days a workspace still has when it picks a plan, carried into Stripe
 * Checkout. Free of server imports so tests and client code can read it.
 *
 * WHY. Checkout used to start billing the moment it completed, so a trial
 * owner who chose a plan early paid for the days the trial had already
 * promised them, and a Founding 100 workspace gave up "free until a client
 * pays you" by choosing a plan at all. Passing the trial's end as the
 * subscription's `trial_end` keeps the card on file and moves the first charge
 * to the day the trial was always going to end.
 */
import type { TenantStatus } from "@prisma/client";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Stripe refuses a Checkout `trial_end` less than 48 hours out. The extra hour
 * absorbs the gap between this clock and Stripe's.
 */
export const CHECKOUT_MIN_TRIAL_MS = 49 * HOUR_MS;

/**
 * The trial end to hand Checkout, or null to bill at checkout.
 *
 * Only a workspace that is still TRIALING carries days over. A suspended,
 * canceled or lapsed one has no trial left to keep, so a cancel and resubscribe
 * cannot restart one. A trial with less than CHECKOUT_MIN_TRIAL_MS to run bills
 * at checkout, which costs the customer at most two days.
 */
export function checkoutTrialEnd(
  tenant: { status: TenantStatus; trialEndsAt: Date | null },
  now: Date,
): Date | null {
  if (tenant.status !== "TRIALING" || !tenant.trialEndsAt) return null;
  return tenant.trialEndsAt.getTime() - now.getTime() >= CHECKOUT_MIN_TRIAL_MS
    ? tenant.trialEndsAt
    : null;
}

/** A Date as the whole-second Unix timestamp Stripe's API takes. */
export function stripeTimestamp(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}
