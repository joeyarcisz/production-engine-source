/**
 * Nightly sweep that ends expired free trials.
 *
 * Self-serve signup writes Tenant.trialEndsAt and, before this route existed,
 * nothing read it for anything but a banner. TRIALING is writable by design
 * (lib/billing/enforcement.ts: "a trial that cannot write is not a trial"), so
 * every trial was effectively permanent. This is the job that makes the date
 * mean something: an expired trial becomes SUSPENDED, which is read-only
 * rather than gone.
 *
 * The route is only the two guards and the schedule contract; the work lives
 * in lib/billing/trial-expiry-sweep.ts so its clock can be an input, and, for
 * founders who already chose a plan, in lib/billing/founding-subscription-trials.ts.
 * Referral months the signup could not grant are settled first, in
 * lib/billing/founding-referrals.ts, so a month still owed can keep a trial
 * from lapsing tonight. That pass is off until FOUNDING_REFERRAL_PASS_ENABLED=1;
 * while it is off the route only counts, and logs, the months waiting on it.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    Vercel attaches `Authorization: Bearer $CRON_SECRET` to scheduled
 *    invocations, and an unset CRON_SECRET denies rather than opening a
 *    public trigger that can suspend workspaces.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would read the same TRIALING rows and send the same
 *    workspace its "trial has ended" email twice.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runTrialExpirySweep } from "@/lib/billing/trial-expiry-sweep";
import { extendFoundingSubscriptionTrials } from "@/lib/billing/founding-subscription-trials";
import {
  countOpenFoundingReferrals,
  foundingReferralPassEnabled,
  settleFoundingReferrals,
} from "@/lib/billing/founding-referrals";
import { getStripeClient } from "@/lib/billing/stripe";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Well under the daily interval, well over a healthy sweep. See lib/workflow-lock. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.trialExpiry, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    const now = new Date();
    const referrals = foundingReferralPassEnabled()
      ? await settleFoundingReferrals(now, getStripeClient)
      : { paused: true, open: await countOpenFoundingReferrals() };
    const sweep = await runTrialExpirySweep(now);
    // A founder who chose a plan during the free period is ACTIVE on a
    // trialing subscription, so the sweep above never reads them. Their next
    // free month moves on Stripe instead.
    const subscriptionTrials = await extendFoundingSubscriptionTrials(now, getStripeClient);
    return NextResponse.json({ ...sweep, subscriptionTrials, referrals });
  } finally {
    // Hand the slot back so a fast sweep does not block the next tick. The
    // TTL still covers a crash between claim and release.
    await releaseWorkflowLock(WORKFLOW_LOCKS.trialExpiry);
  }
}
