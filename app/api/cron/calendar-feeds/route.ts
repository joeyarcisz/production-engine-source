/**
 * 15-minute sweep that auto-refreshes subscribed ICS calendars.
 *
 * Before this, a CalendarFeed only re-synced when a user clicked Refresh on
 * the Calendar page's Sources panel, so a feed nobody opened the page for
 * could sit stale indefinitely.
 *
 * The route is only the two guards and the schedule contract; the work lives
 * in lib/calendar-feed-sync.ts so its clock can be an input.
 *
 *  - lib/cron-auth.ts proves the caller is the scheduler, in constant time.
 *    An unset CRON_SECRET denies rather than opening a public trigger.
 *  - lib/workflow-lock.ts proves no earlier sweep is still running. Two
 *    concurrent sweeps would both refresh the same stale feed and race each
 *    other's wipe-and-insert of its cached events.
 */
import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/cron-auth";
import { runCalendarFeedSweep } from "@/lib/calendar-feed-sync";
import {
  WORKFLOW_LOCKS,
  claimWorkflowLock,
  releaseWorkflowLock,
} from "@/lib/workflow-lock";

/** Well under the 15-minute interval, well over a healthy sweep. See lib/workflow-lock. */
const LOCK_TTL_MS = 10 * 60_000;

export async function GET(request: Request) {
  const denied = verifyCronSecret(request);
  if (denied) return denied;

  if (!(await claimWorkflowLock(WORKFLOW_LOCKS.calendarFeeds, LOCK_TTL_MS))) {
    // 200, not an error: an overlapping tick is the lock working, and a
    // scheduler that sees 5xx will retry and make the pile-up worse.
    return NextResponse.json({ skipped: "already_running" });
  }

  try {
    return NextResponse.json(await runCalendarFeedSweep(new Date()));
  } finally {
    await releaseWorkflowLock(WORKFLOW_LOCKS.calendarFeeds);
  }
}
