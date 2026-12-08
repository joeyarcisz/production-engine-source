/**
 * Nightly sweep that fires rights-window expiration alerts.
 *
 * Opening a rights window schedules alerts at 60, 30 and 7 days out, and
 * nothing ever fired them, so a workspace was never told its licence was about
 * to run out. This is the job that makes those dates mean something.
 *
 * The route is only the two guards and the schedule contract; the work lives
 * in lib/traffic/rights-lookahead-sweep.ts so its clock can be an input.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    An unset CRON_SECRET denies rather than opening a public trigger.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would both read the same unfired rows and write the
 *    same workspace its expiry warning twice.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runRightsLookaheadSweep } from "@/lib/traffic/rights-lookahead-sweep";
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

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.rightsLookahead, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runRightsLookaheadSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.rightsLookahead);
  }
}
