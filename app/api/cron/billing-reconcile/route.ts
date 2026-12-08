/**
 * Daily sweep that reconciles every Stripe-backed workspace with Stripe.
 *
 * Stripe stops retrying webhooks after about three days, so a missed event
 * can leave a paying workspace locked or a canceled one open forever. This
 * is the job that makes that impossible: every Stripe customer is read and
 * synced back to reality once a day.
 *
 * The route is only the two guards and the schedule contract; the work lives
 * in lib/billing/reconcile-sweep.ts.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    Vercel attaches `Authorization: Bearer $CRON_SECRET` to scheduled
 *    invocations, and an unset CRON_SECRET denies rather than opening a
 *    public trigger that can corrupt billing state.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would read the same Stripe customers and write the
 *    same state twice.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { getStripeClient, BillingConfigurationError } from "@/lib/billing/stripe";
import { runBillingReconcileSweep } from "@/lib/billing/reconcile-sweep";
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

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.billingReconcile, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    let stripe;
    try {
      stripe = getStripeClient();
    } catch (error) {
      if (error instanceof BillingConfigurationError) {
        // Billing is not configured, so there is nothing to reconcile. Return
        // 200 so the scheduler does not retry.
        return NextResponse.json({ skipped: "billing_not_configured" });
      }
      throw error;
    }

    return NextResponse.json(await runBillingReconcileSweep(stripe));
  } finally {
    // Hand the slot back so a fast sweep does not block the next tick. The
    // TTL still covers a crash between claim and release.
    await releaseWorkflowLock(WORKFLOW_LOCKS.billingReconcile);
  }
}
