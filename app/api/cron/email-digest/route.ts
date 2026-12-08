/**
 * Morning email report: yesterday's mail and what happened to it, emailed to
 * the people who sent it. The work lives in lib/email-alerts.ts; this route is
 * the two guards (cron secret, workflow lock), same as the other cron routes.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runEmailDigest } from "@/lib/email-alerts";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Well under the daily interval, well over a healthy run. See lib/workflow-lock. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.emailDigest, LOCK_TTL_MS))) {
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runEmailDigest(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.emailDigest);
  }
}
