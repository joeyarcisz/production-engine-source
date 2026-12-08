/**
 * Daily nudge for W-9 requests nobody has answered.
 *
 * A request that sat at VIEWED went nowhere: the crew member opened it once
 * and nothing asked again. The work lives in lib/w9-reminders.ts so its clock
 * can be an input; this route is the two guards (cron secret, workflow lock)
 * and the schedule contract, same as the other cron routes.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runW9ReminderSweep } from "@/lib/w9-reminders";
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

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.w9Reminders, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runW9ReminderSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.w9Reminders);
  }
}
