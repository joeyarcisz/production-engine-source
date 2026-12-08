/**
 * Daily sweep that lapses pending holds whose expiry has passed.
 *
 * A hold is an option with a clock on it. `Hold.expiresAt` and
 * `HoldStatus.EXPIRED` both existed and nothing ever wrote that status, so a
 * lapsed hold stayed PENDING and kept counting as a live conflict against the
 * crew member or location it was on. This is the job that makes the expiry
 * date mean something.
 *
 * The route is only the two guards and the schedule contract; the work lives
 * in lib/pre-pro/expire-lapsed-holds.ts so its clock can be an input.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    An unset CRON_SECRET denies rather than opening a public trigger.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would both read the same pending rows and write the
 *    same workspace two activity entries for one lapse.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runExpireLapsedHoldsSweep } from "@/lib/pre-pro/expire-lapsed-holds";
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

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.expireHolds, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runExpireLapsedHoldsSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.expireHolds);
  }
}
