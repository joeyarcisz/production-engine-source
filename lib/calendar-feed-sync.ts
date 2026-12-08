/**
 * Refresh logic for a subscribed ICS calendar (CalendarFeed), and the sweep
 * that runs it on a schedule instead of only when a user clicks Refresh.
 *
 * `refreshCalendarFeed` is the exact body that used to live inline in
 * app/api/production/calendar/feeds/[id]/refresh/route.ts. It is pulled out
 * here, unchanged, so it has two callers: the click-to-refresh route (one
 * feed, one tenant, from an authenticated request) and the cron sweep below
 * (every stale feed, every tenant, on a schedule). Both callers already hold
 * an ambient tenant scope when they call it (the route via requireAdminUser,
 * the sweep via withTenant per tenant below), so this function never takes a
 * tenantId parameter for reads; it relies on the Prisma scoping extension to
 * filter CalendarFeed by the ambient tenant, and stamps tenantId explicitly
 * only where it writes new rows (CalendarFeedEvent.createMany, from
 * feed.tenantId), because the extension does not auto-stamp createMany.
 *
 * `runCalendarFeedSweep` is modeled on
 * lib/pre-pro/expire-lapsed-holds.ts: `now` is a parameter, never
 * `new Date()` inside; one tenant throwing does not stop the rest; and a
 * feed's own refresh throwing does not stop the next feed in that tenant.
 * `refresh` is an injectable dependency (defaulting to `refreshCalendarFeed`)
 * so tests can drive the sweep's selection and counting logic without making
 * a network call.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { fetchAndParseIcs } from "@/lib/ics-parser";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import type { CalendarFeed } from "@prisma/client";

export type RefreshOutcome =
  | { kind: "not_found" }
  | { kind: "fetch_failed"; message: string }
  | { kind: "ok"; feed: CalendarFeed; imported: number };

// Fetch the feed URL, parse all VEVENTs, and upsert them into
// CalendarFeedEvent. Events present in the source replace whatever was
// cached locally; events removed upstream are dropped from the cache.
// On parse/fetch failure we record lastSyncError but keep cached rows
// intact so the UI stays usable.
export async function refreshCalendarFeed(
  feedId: string,
): Promise<RefreshOutcome> {
  const feed = await prisma.calendarFeed.findFirst({
    where: { id: feedId },
  });
  if (!feed) {
    return { kind: "not_found" };
  }

  let parsed;
  try {
    parsed = await fetchAndParseIcs(feed.url);
  } catch (fetchError) {
    // Persist the detailed reason to lastSyncError (surfaced in the feed UI)
    // and log it, but do NOT reflect the raw upstream error in the HTTP
    // response: a fetch failure can leak internal network topology / SSRF
    // probe results to the caller.
    const message =
      fetchError instanceof Error ? fetchError.message : String(fetchError);
    logError(
      {
        route: "POST /api/production/calendar/feeds/[id]/refresh",
        step: "fetch",
      },
      fetchError,
    );
    await prisma.calendarFeed.update({
      where: { id: feedId },
      data: { lastSyncedAt: new Date(), lastSyncError: message },
    });
    return { kind: "fetch_failed", message };
  }

  // Replace strategy: delete cached events for this feed, then bulk insert.
  // Calendars are typically small (hundreds, not millions), so a wipe-and-
  // reload keeps logic simple and guarantees deletes propagate.
  // Skip duplicate UIDs in the source (some calendars emit them on
  // recurring rule expansions we don't handle yet).
  const seen = new Set<string>();
  const rows = parsed
    .filter((e) => {
      if (seen.has(e.uid)) return false;
      seen.add(e.uid);
      return true;
    })
    .map((e) => ({
      tenantId: feed.tenantId,
      feedId: feed.id,
      uid: e.uid,
      title: e.title,
      description: e.description,
      location: e.location,
      startAt: e.startAt,
      endAt: e.endAt,
      allDay: e.allDay,
    }));

  const updated = await prisma.$transaction(async (tx) => {
    await tx.calendarFeedEvent.deleteMany({ where: { feedId: feed.id } });
    if (rows.length) await tx.calendarFeedEvent.createMany({ data: rows });
    return tx.calendarFeed.update({
      where: { id: feed.id },
      data: {
        lastSyncedAt: new Date(),
        lastSyncError: null,
        eventCount: rows.length,
      },
    });
  });
  return { kind: "ok", feed: updated, imported: rows.length };
}

/** A feed this stale (or never synced) is due for an automatic refresh. */
export const FEED_STALE_AFTER_MS = 10 * 60_000;

export interface CalendarFeedSweepResult {
  tenants: number;
  checked: number;
  refreshed: number;
  failed: number;
}

/** Auto-refresh every stale, enabled calendar feed, in every workspace. */
export async function runCalendarFeedSweep(
  now: Date,
  refresh: (feedId: string) => Promise<RefreshOutcome> = refreshCalendarFeed,
): Promise<CalendarFeedSweepResult> {
  let checked = 0;
  let refreshed = 0;
  let failed = 0;

  // Tenant carries no tenantId column, so it sits outside the scoping
  // extension and this cross-tenant read needs no scope.
  const tenants = await prisma.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    select: { id: true },
  });

  for (const tenant of tenants) {
    try {
      const result = await withTenant(
        { tenantId: tenant.id, writable: true },
        () => sweepTenantFeeds(now, refresh, tenant.id),
      );
      checked += result.checked;
      refreshed += result.refreshed;
      failed += result.failed;
    } catch (error) {
      failed++;
      logError({ route: "cron/calendar-feeds", tenantId: tenant.id }, error);
    }
  }

  return { tenants: tenants.length, checked, refreshed, failed };
}

/** The per-workspace half. Assumes an ambient writable tenant scope. */
async function sweepTenantFeeds(
  now: Date,
  refresh: (feedId: string) => Promise<RefreshOutcome>,
  tenantId: string,
): Promise<{ checked: number; refreshed: number; failed: number }> {
  const staleBefore = new Date(now.getTime() - FEED_STALE_AFTER_MS);
  const feeds = await prisma.calendarFeed.findMany({
    where: {
      enabled: true,
      OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: staleBefore } }],
    },
    select: { id: true },
  });
  if (feeds.length === 0) return { checked: 0, refreshed: 0, failed: 0 };

  let refreshed = 0;
  let failed = 0;
  for (const feed of feeds) {
    try {
      const outcome = await refresh(feed.id);
      if (outcome.kind === "ok") refreshed++;
      else if (outcome.kind === "fetch_failed") failed++;
    } catch (error) {
      failed++;
      logError(
        { route: "cron/calendar-feeds", tenantId, feedId: feed.id },
        error,
      );
    }
  }

  return { checked: feeds.length, refreshed, failed };
}
