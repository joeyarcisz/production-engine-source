import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildSubscriptionIcs,
  shootDayTitle,
  subscriptionLinks,
  type FeedShootDay,
} from "../../lib/calendar-subscription";
import { parseIcs } from "../../lib/ics-parser";
import { startDatabase } from "./helpers/ephemeral-db";

const NOW = new Date("2026-09-18T15:00:00.000Z");

function day(overrides: Partial<FeedShootDay>): FeedShootDay {
  return {
    id: "day",
    projectId: "prj",
    projectName: "Northstar",
    date: new Date("2026-09-22T12:00:00.000Z"),
    holdStatus: "pencil",
    label: null,
    startTime: "07:00",
    wrapTime: null,
    locationName: null,
    locationAddress: null,
    notes: null,
    updatedAt: NOW,
    ...overrides,
  };
}

test("the hold tier leads the title and a confirmed day is just the project", () => {
  assert.equal(shootDayTitle("pencil", "Northstar"), "Pencil · Northstar");
  assert.equal(shootDayTitle("first_hold", "Northstar"), "1st Hold · Northstar");
  assert.equal(shootDayTitle("second_hold", "Northstar"), "2nd Hold · Northstar");
  assert.equal(shootDayTitle("confirmed", "Northstar"), "Northstar");
});

test("the feed round-trips through the repo's own ICS parser", () => {
  const ics = buildSubscriptionIcs({
    calendarName: "PE Demo · Production Engine",
    now: NOW,
    shootDays: [
      day({ id: "a", holdStatus: "first_hold", label: "Shoot day 1", wrapTime: "19:00", locationName: "Dallas, TX" }),
      day({ id: "b", holdStatus: "confirmed", projectName: "Harbor & Pine; Spot, Two" }),
      day({ id: "c", holdStatus: "released" }),
    ],
    events: [
      {
        id: "meet",
        title: "Client call",
        description: null,
        location: null,
        startAt: new Date("2026-09-21T16:00:00.000Z"),
        endAt: null,
        allDay: false,
        projectId: null,
        updatedAt: NOW,
      },
      {
        id: "travel",
        title: "Travel",
        description: "Fly to Austin",
        location: null,
        startAt: new Date("2026-09-23T12:00:00.000Z"),
        endAt: new Date("2026-09-24T12:00:00.000Z"),
        allDay: true,
        projectId: "prj",
        updatedAt: NOW,
      },
    ],
    projectUrl: (id) => `https://production-engine.com/app/production/projects/${id}`,
  });

  const parsed = parseIcs(ics);
  const byUid = new Map(parsed.map((e) => [e.uid, e]));

  // Released days come off the phone entirely.
  assert.equal(byUid.has("pe-shoot-c@production-engine.com"), false);
  assert.equal(parsed.length, 4);

  const hold = byUid.get("pe-shoot-a@production-engine.com");
  assert.equal(hold?.title, "1st Hold · Northstar");
  assert.equal(hold?.allDay, true);
  assert.equal(hold?.startAt.toISOString(), "2026-09-22T00:00:00.000Z");
  assert.match(hold?.description ?? "", /Call 07:00, wrap 19:00/);

  // Commas and semicolons in a project name survive escaping.
  assert.equal(
    byUid.get("pe-shoot-b@production-engine.com")?.title,
    "Harbor & Pine; Spot, Two",
  );

  // A timed event saved without an end still reads as an hour.
  const call = byUid.get("pe-event-meet@production-engine.com");
  assert.equal(call?.allDay, false);
  assert.equal(call?.endAt?.toISOString(), "2026-09-21T17:00:00.000Z");

  // Hold versus booking is carried as status, not only in the title.
  assert.match(ics, /UID:pe-shoot-a@production-engine\.com[\s\S]*?STATUS:TENTATIVE/);
  assert.match(ics, /UID:pe-shoot-b@production-engine\.com[\s\S]*?STATUS:CONFIRMED/);
});

test("every content line is CRLF-terminated and at most 75 octets", () => {
  const ics = buildSubscriptionIcs({
    calendarName: "A workspace whose name is long enough to need folding · Production Engine",
    now: NOW,
    shootDays: [day({ notes: "é".repeat(120) })],
    events: [],
    projectUrl: (id) => `https://production-engine.com/app/production/projects/${id}`,
  });
  assert.ok(ics.endsWith("\r\n"));
  assert.doesNotMatch(ics.replace(/\r\n/g, ""), /\n/);
  for (const line of ics.split("\r\n")) {
    assert.ok(Buffer.byteLength(line, "utf8") <= 75, `too long: ${line}`);
  }
  // Folding is lossless: the parser reads the long notes back whole.
  assert.match(parseIcs(ics)[0]?.description ?? "", new RegExp("é".repeat(120)));
});

test("one feed URL becomes the Apple, Google and plain forms", () => {
  const links = subscriptionLinks("https://production-engine.com/api/calendar/feed/abc.ics");
  assert.equal(links.webcalUrl, "webcal://production-engine.com/api/calendar/feed/abc.ics");
  assert.equal(
    links.googleUrl,
    "https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fproduction-engine.com%2Fapi%2Fcalendar%2Ffeed%2Fabc.ics",
  );
});

test("the public feed route keeps the public-token order of checks", () => {
  const route = readFileSync("app/api/calendar/feed/[token]/route.ts", "utf8");
  const rate = route.indexOf("rateLimitGuard(RATE_LIMITS.calendarFeed)");
  const resolve = route.indexOf("resolveCalendarSubscriptionToken(token)");
  const scope = route.indexOf("withTenant({ tenantId: resolved.tenantId }");
  assert.ok(rate > 0 && resolve > rate && scope > resolve);
  const redact = readFileSync("lib/observability/redact.ts", "utf8");
  assert.match(redact, /"\/api\/calendar\/feed"/);
});

test("the feed shows a member only what they may see, in their own workspace", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { resolveCalendarSubscriptionToken } = await import("../../lib/public-tokens");
    const { loadSubscriptionFeed } = await import("../../lib/calendar-subscription");
    const { generatePublicToken } = await import("../../lib/tokens");

    const tenantA = await prismaUnsafe.tenant.create({ data: { slug: "cal-sub-a", name: "Cal Sub A" } });
    const tenantB = await prismaUnsafe.tenant.create({ data: { slug: "cal-sub-b", name: "Cal Sub B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenantB.id }, fn);

    const seedProject = async (tenantId: string, name: string, deleted = false) => {
      const client = await prisma.client.create({ data: { tenantId, name: `${name} client` } });
      return prisma.project.create({
        data: { tenantId, name, clientId: client.id, deletedAt: deleted ? new Date() : null },
      });
    };
    const seedDay = (tenantId: string, projectId: string, date: string, holdStatus: "pencil" | "first_hold" | "released" | "confirmed") =>
      prisma.scheduleDay.create({
        data: { tenantId, projectId, date: new Date(`${date}T12:00:00.000Z`), startTime: "07:00", holdStatus },
      });

    const { assigned, other } = await asA(async () => {
      const assigned = await seedProject(tenantA.id, "Assigned Job");
      const other = await seedProject(tenantA.id, "Other Job");
      const gone = await seedProject(tenantA.id, "Deleted Job", true);
      await seedDay(tenantA.id, assigned.id, "2026-09-22", "first_hold");
      await seedDay(tenantA.id, assigned.id, "2026-09-23", "released");
      await seedDay(tenantA.id, other.id, "2026-09-24", "pencil");
      await seedDay(tenantA.id, gone.id, "2026-09-25", "confirmed");
      // Older than the lookback window.
      await seedDay(tenantA.id, other.id, "2026-06-01", "confirmed");
      await prisma.membership.createMany({
        data: [
          { tenantId: tenantA.id, clerkUserId: "owner-a", email: "owner@a.test", role: "OWNER", status: "ACTIVE" },
          { tenantId: tenantA.id, clerkUserId: "field-a", email: "field@a.test", role: "FIELD_PRODUCER", status: "ACTIVE", permissions: { sections: ["production"] } },
          { tenantId: tenantA.id, clerkUserId: "docs-a", email: "docs@a.test", role: "MEMBER", status: "ACTIVE", permissions: { sections: ["documents"] } },
          { tenantId: tenantA.id, clerkUserId: "gone-a", email: "gone@a.test", role: "OWNER", status: "SUSPENDED" },
        ],
      });
      await prisma.projectMember.create({ data: { tenantId: tenantA.id, projectId: assigned.id, userId: "field-a" } });
      return { assigned, other };
    });
    await asB(async () => {
      const foreign = await seedProject(tenantB.id, "Foreign Job");
      await seedDay(tenantB.id, foreign.id, "2026-09-22", "confirmed");
    });

    const token = generatePublicToken();
    await asA(() =>
      prisma.calendarSubscription.create({ data: { tenantId: tenantA.id, userId: "owner-a", token } }),
    );

    await t.test("a token resolves to its own workspace, and garbage never reaches the database", async () => {
      const resolved = await resolveCalendarSubscriptionToken(token);
      assert.equal(resolved?.tenantId, tenantA.id);
      assert.equal(resolved?.userId, "owner-a");
      assert.equal(await resolveCalendarSubscriptionToken("not-a-token"), null);
      assert.equal(await resolveCalendarSubscriptionToken(generatePublicToken()), null);
    });

    await t.test("an owner sees every live, unreleased day in the window and nothing foreign", async () => {
      const feed = await asA(() => loadSubscriptionFeed("owner-a", NOW));
      assert.ok(feed);
      assert.deepEqual(
        feed.shootDays.map((d) => `${d.projectName}:${d.holdStatus}`).sort(),
        ["Assigned Job:first_hold", "Other Job:pencil"],
      );
      assert.equal(feed.calendarName, "Cal Sub A · Production Engine");
    });

    await t.test("a field producer sees only their assigned project", async () => {
      const feed = await asA(() => loadSubscriptionFeed("field-a", NOW));
      assert.deepEqual(feed?.shootDays.map((d) => d.projectId), [assigned.id]);
      assert.ok(!feed?.shootDays.some((d) => d.projectId === other.id));
    });

    await t.test("no Production section, or no longer a member, means no feed", async () => {
      assert.equal(await asA(() => loadSubscriptionFeed("docs-a", NOW)), null);
      assert.equal(await asA(() => loadSubscriptionFeed("gone-a", NOW)), null);
      assert.equal(await asA(() => loadSubscriptionFeed("nobody", NOW)), null);
    });
  } finally {
    await db.stop();
  }
});
