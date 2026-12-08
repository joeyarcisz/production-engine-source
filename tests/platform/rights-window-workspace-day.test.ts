import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  adminDateInputSchema,
  normalizeAdminDateInput,
  normalizeAdminDateInputInZone,
} from "@/lib/admin-date-input";
import { dayBoundaryInZone, isoDayInZone } from "@/lib/dates";
import { harborPineJob } from "@/lib/example-jobs/harbor-pine";
import { mesquiteMainJob } from "@/lib/example-jobs/mesquite-main";
import { northstarJobExtras } from "@/lib/example-jobs/northstar";
import { ridgelineJob } from "@/lib/example-jobs/ridgeline";
import type { ExampleJobContext, ExampleJobSpec } from "@/lib/example-jobs/types";
import { isExpirationDue } from "@/lib/rights-expiration";
import { withTenant } from "@/lib/tenant-context";
import { rightsWindowLookaheadRebuild } from "@/lib/traffic-guards";

/**
 * A rights window's start and end are instants, printed as the workspace's day.
 *
 * The rights lists, the project rights page and (since #904) the wrap packet
 * already read them that way. The window's own detail page did not: it printed
 * and seeded its edit fields with the UTC day, and its PATCH stored a picked
 * YYYY-MM-DD as midnight UTC. In a Chicago workspace the Northstar example
 * window, which ended 2027-09-04T00:00Z, read 2027-09-04 on its detail page
 * and 2027-09-03 everywhere else.
 *
 * The rule now: a date-only value, from the detail page's PATCH or the Budget
 * tab's quick-add POST, is that day in the workspace's zone. A start is the
 * day's first instant (00:00:00.000 local) and an end its last (23:59:59.999
 * local), so a licence runs through the day it names, a one-day window is
 * valid, and both print back as the day that was picked. A full ISO datetime,
 * which RightsWindowForm sends from its datetime-local fields, passes through.
 *
 * The expiration alerts need nothing new. Due-ness is derived from the endsAt
 * instant (lib/rights-expiration), and the PATCH decides whether to rebuild the
 * untouched lookaheads by comparing the normalized instant, so the alerts move
 * exactly when the stored end moves.
 */

function read(path: string): string {
  return readFileSync(path, "utf8");
}

const DETAIL_PAGE = read("app/app/traffic/rights-windows/[id]/page.tsx");
const PATCH_ROUTE = read("app/api/traffic/rights-windows/[id]/route.ts");
const POST_ROUTE = read("app/api/traffic/rights-windows/route.ts");
const BUDGET_TAB = read("app/app/production/projects/[id]/tabs/BudgetTab.tsx");
const COCKPIT_PAGE = read("app/app/traffic/page.tsx");
const VERSIONS_PAGE = read("app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx");

const RAW_UTC_DAY = /\.toISOString\(\)\s*\.slice\(0,\s*10\)/;
const CHICAGO = "America/Chicago";
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

test("the Northstar end read as two different days on two pages", () => {
  const seededEnd = new Date("2027-09-04T00:00:00.000Z");
  // The detail page's old rendering.
  assert.equal(seededEnd.toISOString().slice(0, 10), "2027-09-04");
  // The rights lists and the wrap packet, in the pe-demo workspace's zone.
  assert.equal(isoDayInZone(seededEnd, CHICAGO), "2027-09-03");
  // And the old PATCH wrote exactly that shape for a day picked on the page.
  assert.equal(normalizeAdminDateInput("2027-09-04")?.toISOString(), "2027-09-04T00:00:00.000Z");
});

test("a picked end is the last instant of that day in the workspace zone", () => {
  const end = normalizeAdminDateInputInZone("2027-09-03", "end", CHICAGO);
  assert.equal(end?.toISOString(), "2027-09-04T04:59:59.999Z");
  assert.equal(isoDayInZone(end, CHICAGO), "2027-09-03");
  assert.equal(isoDayInZone(new Date(end!.getTime() + 1), CHICAGO), "2027-09-04");
});

test("a picked start is the first instant of that day in the workspace zone", () => {
  const start = normalizeAdminDateInputInZone("2027-09-03", "start", CHICAGO);
  assert.equal(start?.toISOString(), "2027-09-03T05:00:00.000Z");
  assert.equal(isoDayInZone(start, CHICAGO), "2027-09-03");
  assert.equal(isoDayInZone(new Date(start!.getTime() - 1), CHICAGO), "2027-09-02");
});

test("both boundaries print back as the picked day in any zone, DST days included", () => {
  const zones = [CHICAGO, "America/Los_Angeles", "Europe/London", "Asia/Tokyo", "Pacific/Auckland", "UTC"];
  // A plain day, US spring forward and fall back, EU spring forward, a year end.
  const days = ["2027-09-03", "2026-03-08", "2026-11-01", "2026-03-29", "2026-12-31"];
  for (const zone of zones) {
    for (const day of days) {
      const start = dayBoundaryInZone(day, "start", zone)!;
      const end = dayBoundaryInZone(day, "end", zone)!;
      const label = `${day} in ${zone}`;
      assert.equal(isoDayInZone(start, zone), day, `${label}: start`);
      assert.equal(isoDayInZone(end, zone), day, `${label}: end`);
      assert.notEqual(isoDayInZone(new Date(start.getTime() - 1), zone), day, `${label}: before start`);
      assert.notEqual(isoDayInZone(new Date(end.getTime() + 1), zone), day, `${label}: after end`);
    }
  }
  // Next midnight less 1 ms, not start plus 24 hours: a DST day is not 24 long.
  const length = (day: string) =>
    dayBoundaryInZone(day, "end", CHICAGO)!.getTime() + 1 - dayBoundaryInZone(day, "start", CHICAGO)!.getTime();
  assert.equal(length("2026-03-08"), 23 * HOUR_MS);
  assert.equal(length("2026-11-01"), 25 * HOUR_MS);
});

test("a one-day window is valid", () => {
  const start = normalizeAdminDateInputInZone("2027-09-03", "start", CHICAGO)!;
  const end = normalizeAdminDateInputInZone("2027-09-03", "end", CHICAGO)!;
  // Both routes refuse `endsAt <= startsAt`.
  assert.ok(end > start);
});

test("a full ISO datetime passes through as the instant it names", () => {
  const instant = "2027-09-03T22:00:00.000Z";
  assert.equal(normalizeAdminDateInputInZone(instant, "end", CHICAGO)?.toISOString(), instant);
  assert.equal(normalizeAdminDateInputInZone(instant, "start", CHICAGO)?.toISOString(), instant);
  assert.ok(adminDateInputSchema.safeParse(instant).success);
  assert.ok(adminDateInputSchema.safeParse("2027-09-03").success);
});

test("a zone Intl does not know reads as UTC, and a day that does not exist is refused", () => {
  // TenantConfig.ianaTimezone is free-form, so a typo must not become a 500.
  assert.equal(
    normalizeAdminDateInputInZone("2027-09-03", "end", "America/Chicgo")?.toISOString(),
    "2027-09-03T23:59:59.999Z",
  );
  assert.equal(dayBoundaryInZone("2026-02-31", "start", CHICAGO), null);
  assert.equal(dayBoundaryInZone("2026-9-3", "start", CHICAGO), null);
  assert.equal(normalizeAdminDateInputInZone("", "end", CHICAGO), null);
});

test("with no zone passed, the tenant scope's zone decides the day", async () => {
  const end = await withTenant({ tenantId: "rights-tz", timezone: CHICAGO }, () =>
    dayBoundaryInZone("2027-09-03", "end"),
  );
  assert.equal(end?.toISOString(), "2027-09-04T04:59:59.999Z");
});

test("the alerts open as many days before the end as they say, and move only with it", () => {
  const end = normalizeAdminDateInputInZone("2027-09-03", "end", CHICAGO)!;
  // The window runs through Sep 3, so Aug 28 is the first day with 7 days of
  // licence left. The 7-day alert opens at its first instant, not before.
  const aug27Noon = new Date("2027-08-27T17:00:00.000Z");
  const aug28Midnight = normalizeAdminDateInputInZone("2027-08-28", "start", CHICAGO)!;
  assert.equal(isExpirationDue(end, 7, aug27Noon), false);
  assert.equal(isExpirationDue(end, 7, aug28Midnight), true);

  // The PATCH rebuilds untouched lookaheads when the normalized end moves.
  // Saving the day the window already ends on reads to the same instant, so
  // it leaves them, and their history, alone.
  assert.equal(
    rightsWindowLookaheadRebuild({
      currentEndsAt: end,
      nextEndsAt: normalizeAdminDateInputInZone("2027-09-03", "end", CHICAGO)!,
    }),
    false,
  );
  assert.equal(
    rightsWindowLookaheadRebuild({
      currentEndsAt: end,
      nextEndsAt: normalizeAdminDateInputInZone("2027-09-10", "end", CHICAGO)!,
    }),
    true,
  );
});

test("the detail page prints and seeds its dates in the workspace zone", () => {
  assert.doesNotMatch(DETAIL_PAGE, RAW_UTC_DAY, "a raw UTC calendar day is back on the rights window page");
  // The page renders after its scope unwinds, where formatAdminDateIso would
  // quietly fall back to UTC, so the zone is resolved in scope and carried out.
  assert.doesNotMatch(DETAIL_PAGE, /import[^;]*formatAdminDateIso|formatAdminDateIso\(/);
  const scopeStart = DETAIL_PAGE.indexOf("runPageInTenantScope(async () => {");
  const zoneRead = DETAIL_PAGE.indexOf("const timeZone = await getTenantTimeZone();");
  const scopeEnd = DETAIL_PAGE.indexOf('if (!scoped) redirect("/sign-in");');
  assert.ok(scopeStart >= 0 && scopeStart < zoneRead && zoneRead < scopeEnd, "the zone is read inside the tenant scope");
  assert.match(DETAIL_PAGE, /const isoDay = \(value: Date\) => isoDayInZone\(value, timeZone\);/);
  for (const use of [
    '{ label: "Starts", value: isoDay(window.startsAt) }',
    '{ label: "Ends", value: isoDay(window.endsAt) }',
    "value: isoDay(window.startsAt),",
    "value: isoDay(window.endsAt),",
  ]) {
    assert.ok(DETAIL_PAGE.includes(use), `${use} is missing`);
  }
});

test("the PATCH and the POST read a picked day in the workspace zone", () => {
  assert.match(PATCH_ROUTE, /const timeZone = await getTenantTimeZone\(\);/);
  assert.ok(PATCH_ROUTE.includes('normalizeAdminDateInputInZone(body.startsAt, "start", timeZone)'));
  assert.ok(PATCH_ROUTE.includes('normalizeAdminDateInputInZone(body.endsAt, "end", timeZone)'));
  assert.doesNotMatch(PATCH_ROUTE, /normalizeAdminDateInput\(/, "the UTC-midnight reading is back in the PATCH");
  // The rebuild compares the normalized end, not the raw string.
  assert.ok(PATCH_ROUTE.includes("nextEndsAt: body.endsAt !== undefined ? nextEndsAt : undefined"));

  assert.ok(POST_ROUTE.includes("startsAt: adminDateInputSchema,"));
  assert.ok(POST_ROUTE.includes("endsAt: adminDateInputSchema,"));
  assert.match(POST_ROUTE, /const timeZone = await getTenantTimeZone\(\);/);
  assert.ok(POST_ROUTE.includes('normalizeAdminDateInputInZone(d.startsAt, "start", timeZone)'));
  assert.ok(POST_ROUTE.includes('normalizeAdminDateInputInZone(d.endsAt, "end", timeZone)'));
  assert.doesNotMatch(POST_ROUTE, /new Date\(d\.(startsAt|endsAt)\)/);
});

test("the Budget tab sends the picked days, not UTC boundaries", () => {
  assert.ok(BUDGET_TAB.includes("startsAt: rightsStart,"));
  assert.ok(BUDGET_TAB.includes("endsAt: rightsEnd,"));
  assert.doesNotMatch(BUDGET_TAB, /(startsAt|endsAt): (startsAt|endsAt)\.toISOString\(\)/);
});

test("the traffic cockpit and the versions page print the window in the workspace zone", () => {
  assert.doesNotMatch(COCKPIT_PAGE, /w\.(startsAt|endsAt)\.toISOString\(\)/);
  assert.ok(COCKPIT_PAGE.includes("formatAdminDateIso(w.endsAt)"));
  assert.match(COCKPIT_PAGE, /runPageInTenantScope\(\(\) => TrafficQueue\(/);

  assert.doesNotMatch(VERSIONS_PAGE, /w\.(startsAt|endsAt)\.toISOString\(\)/);
  assert.ok(VERSIONS_PAGE.includes("formatAdminDateIso(w.startsAt)"));
  assert.ok(VERSIONS_PAGE.includes("formatAdminDateIso(w.endsAt)"));
  assert.match(VERSIONS_PAGE, /runPageInTenantScope\(\(\) => Page\(/);
});

/**
 * A seeded rights date has no workspace zone to be written in, so it sits at
 * noon UTC, like ctx.day(): that is the same calendar day everywhere from
 * UTC-11 to UTC+11. Northstar's fixed dates sat at midnight UTC, the evening
 * before across the US.
 */
function exampleContext(): ExampleJobContext {
  const weekStart = new Date("2026-09-21T00:00:00.000Z");
  let tokens = 0;
  return {
    id: (key) => `ex-${key}`,
    userId: "user-under-test",
    // Noon, so rolling "N days from now" windows land at noon too.
    now: new Date("2026-09-23T12:00:00.000Z"),
    weekStart,
    day: (offset) => new Date(weekStart.getTime() + offset * DAY_MS + 12 * HOUR_MS),
    at: (offset, hhmm) => {
      const [h, m] = hhmm.split(":").map(Number);
      return new Date(weekStart.getTime() + offset * DAY_MS + h * HOUR_MS + m * 60_000);
    },
    templateIds: {
      nda: "template-nda",
      "independent-contractor-agreement": "template-ica",
      "crew-deal-memo": "template-crew-deal-memo",
      "crew-invoice": "template-crew-invoice",
      "client-invoice": "template-client-invoice",
      "talent-release": "template-talent-release",
      "location-release": "template-location-release",
    },
    clientIds: {
      northstar: "client-northstar",
      harborPine: "client-harbor-pine",
      ridgeline: "client-ridgeline",
      mesquiteMain: "client-mesquite-main",
    },
    projectCreatedAt: {
      northstar: new Date("2026-07-20T15:00:00.000Z"),
      harborPine: new Date("2026-09-14T15:00:00.000Z"),
      ridgeline: new Date("2026-09-14T15:00:00.000Z"),
      mesquiteMain: new Date("2026-09-14T15:00:00.000Z"),
    },
    accessCode: () => `CODE${++tokens}`,
    viewToken: () => `VIEW${++tokens}`,
    shareToken: () => `SHARE${++tokens}`,
    internalBoardId: "internal-board",
  };
}

test("every example rights window reads the same day in every US and Asian zone", () => {
  const specs: Array<[string, ExampleJobSpec]> = [
    ["northstar", northstarJobExtras],
    ["harbor-pine", harborPineJob],
    ["ridgeline", ridgelineJob],
    ["mesquite-main", mesquiteMainJob],
  ];
  let checked = 0;
  for (const [name, spec] of specs) {
    for (const row of spec(exampleContext()).rightsWindow ?? []) {
      for (const field of ["startsAt", "endsAt"] as const) {
        const value = new Date(row.create[field]);
        const utcDay = isoDayInZone(value, "UTC");
        for (const zone of ["America/Los_Angeles", CHICAGO, "America/New_York", "Asia/Tokyo"]) {
          assert.equal(isoDayInZone(value, zone), utcDay, `${name} ${row.create.id} ${field} in ${zone}`);
        }
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 20, `expected every seeded window, checked ${checked} dates`);

  const hero = northstarJobExtras(exampleContext()).rightsWindow?.find(
    (row) => row.create.id === "ex-ns-rights-window-hero",
  );
  assert.ok(hero, "the Northstar hero window is seeded");
  assert.equal(isoDayInZone(new Date(hero.create.startsAt), CHICAGO), "2026-09-04");
  assert.equal(isoDayInZone(new Date(hero.create.endsAt), CHICAGO), "2027-09-04");
});
