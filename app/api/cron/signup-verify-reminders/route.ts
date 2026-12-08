/**
 * Hourly: the one reminder to people who asked for a workspace and never
 * confirmed the address, about a day after they signed up.
 *
 * The work lives in lib/signup/verify-reminder.ts so its clock and its sender
 * can be inputs; this route is the two guards (cron secret, workflow lock) and
 * the schedule contract, same as the other cron routes. Hourly rather than
 * daily so "about a day" means 24 to 25 hours, not up to 48.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runVerifyReminderSweep } from "@/lib/signup/verify-reminder";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Under the hourly interval, well over a healthy sweep. See lib/workflow-lock. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.signupVerifyReminders, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runVerifyReminderSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.signupVerifyReminders);
  }
}
