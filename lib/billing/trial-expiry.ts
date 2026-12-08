/**
 * Which trialing workspaces are due for suspension, pure decision logic, no
 * database, no clock of its own. app/api/cron/trial-expiry/route.ts supplies
 * the rows and the current time; this file decides. Same split as
 * lib/ai/spend-policy.ts, and for the same reason: the rule that takes a
 * customer's write access away should be readable and testable without a
 * database.
 *
 * WHY THIS EXISTS
 * `Tenant.trialEndsAt` was written at signup and then only ever read for
 * display. Nothing moved a tenant off TRIALING, and TRIALING is writable by
 * design (lib/billing/enforcement.ts: "a trial that cannot write is not a
 * trial"), so every self-serve signup became a permanently writable free
 * workspace. The countdown in lib/billing/trial.ts documented the hole in
 * passing, "an expired trial with a live status is a real state", and that
 * sentence is now false, which is the point of this module.
 *
 * WHAT SUSPENSION MEANS HERE
 * SUSPENDED, not CANCELED and not deleted. Under lib/billing/enforcement.ts
 * that blocks writes, AI generation, and external sends while every status
 * stays readable. It is the state the pricing page already promises
 * ("Existing work remains readable after cancellation") and the one Stripe
 * webhooks already produce, so an expired trial lands somewhere the rest of
 * the product already understands rather than in a new fifth state.
 *
 * FOUR THINGS ARE NEVER SUSPENDED, and each is a real defect if it were:
 *
 *   - The reserved pe_baseline tenant. It is a reference-data fixture seeded
 *     ACTIVE on every deploy with no membership (lib/pe-baseline.ts); locking
 *     it would take the shared baseline rows read-only for reasons that have
 *     nothing to do with any customer.
 *   - Anything not TRIALING. ACTIVE, PAST_DUE, SUSPENDED and CANCELED are
 *     owned by the Stripe webhook. A sweep that touched them would fight the
 *     webhook, and re-suspending an already-SUSPENDED tenant would re-send
 *     its notification every night.
 *   - A tenant carrying a Stripe subscription. TRIALING plus a subscription
 *     is a Stripe-managed trial that is mid-conversion; Stripe drives that
 *     row to ACTIVE or PAST_DUE on its own schedule. Suspending it here would
 *     lock out a workspace that is in the middle of paying.
 *   - A tenant with no end date. Self-serve signup always writes one
 *     (lib/signup/service.ts) and provisionUser cannot create a TRIALING
 *     tenant at all, so this should be unreachable, which is exactly why it
 *     must not silently suspend if it ever happens. It is reported instead.
 */
import type { TenantStatus } from "@prisma/client";
import { isBaselineTenant } from "../pe-baseline";
import { trialEndDatePassed } from "./trial";

/** Why a candidate was left alone. Reported per sweep, never swallowed. */
export type TrialExpirySkipReason =
  | "baseline_tenant"
  | "not_trialing"
  | "stripe_owns_the_status"
  | "no_trial_end_date"
  | "trial_still_running";

export type TrialExpiryDecision =
  | { expire: true }
  | { expire: false; reason: TrialExpirySkipReason };

/** The only tenant fields the decision reads. */
export interface TrialExpiryCandidate {
  id: string;
  status: TenantStatus;
  trialEndsAt: Date | null;
  stripeSubscriptionId: string | null;
  /**
   * TenantConfig.ianaTimezone. The column is NOT NULL with a "UTC" default and
   * signup validates what the customer picks, so this is present in practice;
   * null is accepted and treated as UTC rather than throwing inside a sweep.
   */
  ianaTimezone: string | null;
}

const FALLBACK_TIME_ZONE = "UTC";

/**
 * Order matters. The checks run cheapest-and-most-absolute first so the
 * reported reason is the most specific true one: a baseline tenant that also
 * has no end date reports `baseline_tenant`, because that is the fact that
 * would still exclude it if every other field changed.
 */
export function decideTrialExpiry(
  tenant: TrialExpiryCandidate,
  now: Date,
): TrialExpiryDecision {
  if (isBaselineTenant(tenant.id)) {
    return { expire: false, reason: "baseline_tenant" };
  }
  if (tenant.status !== "TRIALING") {
    return { expire: false, reason: "not_trialing" };
  }
  if (tenant.stripeSubscriptionId) {
    return { expire: false, reason: "stripe_owns_the_status" };
  }
  if (!tenant.trialEndsAt) {
    return { expire: false, reason: "no_trial_end_date" };
  }
  if (
    !trialEndDatePassed(
      tenant.trialEndsAt,
      now,
      tenant.ianaTimezone ?? FALLBACK_TIME_ZONE,
    )
  ) {
    return { expire: false, reason: "trial_still_running" };
  }
  return { expire: true };
}

/** Per-sweep tallies, returned by the route and written to the run log. */
export type TrialExpirySkipTally = Record<TrialExpirySkipReason, number>;

export function emptySkipTally(): TrialExpirySkipTally {
  return {
    baseline_tenant: 0,
    not_trialing: 0,
    stripe_owns_the_status: 0,
    no_trial_end_date: 0,
    trial_still_running: 0,
  };
}
