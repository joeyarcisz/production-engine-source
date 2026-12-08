/**
 * Nightly sweep that warns, then releases, Free workspaces no one signs in to
 * (lib/billing/free-idle.ts). It runs half an hour after the trial sweep, so a
 * trial that lands on Free tonight is first read here tomorrow.
 *
 * The same two guards as app/api/cron/trial-expiry: lib/cron-auth.ts proves
 * the caller is the scheduler, and lib/workflow-lock.ts keeps two sweeps from
 * warning the same workspace twice.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runFreeIdleSweep } from "@/lib/billing/free-idle";
import { WORKFLOW_LOCKS, claimWorkflowLock, releaseWorkflowLock } from "@/lib/workflow-lock";

/** Well under the daily interval, well over a healthy sweep. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.freeIdle, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }
  try {
    return NextResponse.json(await runFreeIdleSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.freeIdle);
  }
}
