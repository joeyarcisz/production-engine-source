import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";
import type { RefreshOutcome } from "../../lib/calendar-feed-sync";

/**
 * Outside calendars only re-synced when a user opened the Calendar page and
 * clicked Refresh on a feed. lib/calendar-feed-sync.ts's runCalendarFeedSweep
 * (driven by app/api/cron/calendar-feeds/route.ts every 15 minutes) is what
 * makes that happen without a click.
 */

test("the sweep refreshes stale and never-synced feeds, skips fresh and disabled ones, and one feed's failure does not stop the rest", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { runCalendarFeedSweep, FEED_STALE_AFTER_MS } = await import(
      "../../lib/calendar-feed-sync"
    );

    const tenant = await prisma.tenant.create({
      data: { slug: "calendar-feed-sweep", name: "Calendar Feed Sweep" },
    });
    const asTenant = <T>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id, writable: true }, fn);

    const now = new Date("2026-09-18T12:00:00.000Z");
    const staleAt = new Date(now.getTime() - FEED_STALE_AFTER_MS - 60_000);
    const freshAt = new Date(now.getTime() - 60_000);

    const staleFeed = await asTenant(() =>
      prisma.calendarFeed.create({
        data: {
          tenantId: tenant.id,
          name: "Stale Feed",
          url: "https://stale.example/feed.ics",
          enabled: true,
          lastSyncedAt: staleAt,
        },
      }),
    );
    const freshFeed = await asTenant(() =>
      prisma.calendarFeed.create({
        data: {
          tenantId: tenant.id,
          name: "Fresh Feed",
          url: "https://fresh.example/feed.ics",
          enabled: true,
          lastSyncedAt: freshAt,
        },
      }),
    );
    const disabledFeed = await asTenant(() =>
      prisma.calendarFeed.create({
        data: {
          tenantId: tenant.id,
          name: "Disabled Feed",
          url: "https://disabled.example/feed.ics",
          enabled: false,
          lastSyncedAt: staleAt,
        },
      }),
    );
    const neverSyncedFeed = await asTenant(() =>
      prisma.calendarFeed.create({
        data: {
          tenantId: tenant.id,
          name: "Never Synced Feed",
          url: "https://never.example/feed.ics",
          enabled: true,
          lastSyncedAt: null,
        },
      }),
    );
    const throwingFeed = await asTenant(() =>
      prisma.calendarFeed.create({
        data: {
          tenantId: tenant.id,
          name: "Throwing Feed",
          url: "https://throws.example/feed.ics",
          enabled: true,
          lastSyncedAt: staleAt,
        },
      }),
    );

    const calledWith: string[] = [];
    const mockRefresh = async (feedId: string): Promise<RefreshOutcome> => {
      calledWith.push(feedId);
      if (feedId === throwingFeed.id) {
        throw new Error("network is down");
      }
      // The sweep only reads `.kind` off the outcome to count it; the `feed`
      // payload itself is the caller's business (the refresh route's), so a
      // minimal stand-in is enough here.
      return { kind: "ok", feed: {} as never, imported: 1 };
    };

    const result = await runCalendarFeedSweep(now, mockRefresh);

    // Fresh and disabled feeds were never even asked to refresh.
    assert.ok(!calledWith.includes(freshFeed.id), "fresh feed must be skipped");
    assert.ok(!calledWith.includes(disabledFeed.id), "disabled feed must be skipped");

    // Stale, never-synced, and the throwing feed were all attempted.
    assert.ok(calledWith.includes(staleFeed.id), "stale feed must be refreshed");
    assert.ok(
      calledWith.includes(neverSyncedFeed.id),
      "never-synced feed must be refreshed",
    );
    assert.ok(
      calledWith.includes(throwingFeed.id),
      "a throwing feed must still be attempted",
    );

    // The throw on one feed did not stop the others: both non-throwing
    // candidates were still counted as refreshed.
    assert.deepEqual(result, {
      tenants: 1,
      checked: 3,
      refreshed: 2,
      failed: 1,
    });
  } finally {
    await db.stop();
  }
});

test("the auto-refresh cron carries the full cron contract and runs every 15 minutes", () => {
  const route = readFileSync("app/api/cron/calendar-feeds/route.ts", "utf8");
  const lock = readFileSync("lib/workflow-lock.ts", "utf8");
  const schedule = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons: Array<{ path: string; schedule: string }>;
  };

  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /claimWorkflowLock\(WORKFLOW_LOCKS\.calendarFeeds/);
  assert.match(route, /releaseWorkflowLock\(WORKFLOW_LOCKS\.calendarFeeds\)/);
  assert.match(route, /skipped: "already_running"/);
  assert.match(route, /runCalendarFeedSweep\(new Date\(\)\)/);
  assert.match(lock, /calendarFeeds: "cron:calendar-feeds"/);

  assert.deepEqual(
    schedule.crons.filter((entry) => entry.path === "/api/cron/calendar-feeds"),
    [{ path: "/api/cron/calendar-feeds", schedule: "*/15 * * * *" }],
  );
});
