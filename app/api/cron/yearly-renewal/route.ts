/**
 * Nightly sweep that sends yearly plans their renewal notice
 * (lib/billing/yearly-renewal.ts). It runs half an hour after billing-reconcile,
 * so every workspace's currentPeriodEnd is fresh when it reads them.
 *
 * The same two guards as app/api/cron/trial-expiry: lib/cron-auth.ts proves
 * the caller is the scheduler, and lib/workflow-lock.ts keeps two sweeps from
 * running at once.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runYearlyRenewalSweep } from "@/lib/billing/yearly-renewal";
import { WORKFLOW_LOCKS, claimWorkflowLock, releaseWorkflowLock } from "@/lib/workflow-lock";

/** Well under the daily interval, well over a healthy sweep. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.yearlyRenewal, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }
  try {
    return NextResponse.json(await runYearlyRenewalSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.yearlyRenewal);
  }
}
