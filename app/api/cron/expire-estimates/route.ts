/**
 * Daily sweep that expires open offers whose valid-until day has passed.
 *
 * The client's side of that date was already enforced; the producer's was not,
 * so a dead estimate kept a "Sent" pill and kept counting toward the Pipeline
 * total. lib/estimates/expire-lapsed-estimates.ts explains the whole defect.
 *
 * The route is only the two guards and the schedule contract; the work lives in
 * the lib so its clock can be an input.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    An unset CRON_SECRET denies rather than opening a public trigger.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would read the same rows and write one workspace two
 *    activity entries for one expiry.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runExpireLapsedEstimatesSweep } from "@/lib/estimates/expire-lapsed-estimates";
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

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.expireEstimates, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runExpireLapsedEstimatesSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.expireEstimates);
  }
}
