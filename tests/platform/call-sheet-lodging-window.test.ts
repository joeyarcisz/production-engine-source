/**
 * The Hotel block on a printed call sheet.
 *
 * A call sheet is a safety document. When the lodging window does not match the
 * shoot day, the Hotel section is not rendered wrong: it is not rendered at
 * all (`{hotels.length > 0 && ...}` in lib/call-sheet-print.tsx), so a crew
 * member drives to location with no hotel on the page and nothing on the sheet
 * says anything is missing.
 *
 * Two ways that used to happen, both proved here:
 *  - the day comparison ran on `toISOString().slice(0, 10)` while the day LABEL
 *    two lines up ran on the tenant's zone, so one document kept two calendars;
 *  - a stay with a TBD checkout was skipped outright.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { setAdminTimeZoneResolver } from "../../lib/dates";
import { hotelsForShootDay, shootDayKey, type LodgingStay } from "../../lib/call-sheet-days";

/** Every writer anchors a shoot date at noon UTC. */
const SHOOT_DATE = new Date("2026-08-11T12:00:00.000Z");

function stay(overrides: Partial<LodgingStay> = {}): LodgingStay {
  return {
    hotelName: "The Joule",
    address: "1530 Main St",
    checkInAt: new Date("2026-08-10T12:00:00.000Z"),
    checkOutAt: new Date("2026-08-12T12:00:00.000Z"),
    ...overrides,
  };
}

function withZone<T>(zone: string, fn: () => T): T {
  setAdminTimeZoneResolver(() => zone);
  try {
    return fn();
  } finally {
    setAdminTimeZoneResolver(() => "UTC");
  }
}

describe("the hotel block a crew member reads on a printed call sheet", () => {
  test("a stay spanning the shoot day prints in every workspace zone", () => {
    for (const zone of [
      "UTC",
      "Pacific/Honolulu", // UTC-10
      "America/Los_Angeles", // UTC-7
      "America/New_York", // UTC-4
      "Europe/London",
      "Asia/Tokyo", // UTC+9
      "Pacific/Noumea", // UTC+11
      "Asia/Kamchatka", // UTC+12
      "Pacific/Auckland", // UTC+12/+13
    ]) {
      const hotels = withZone(zone, () => hotelsForShootDay(SHOOT_DATE, [stay()]));
      assert.deepEqual(
        hotels.map((h) => h.propertyName),
        ["The Joule"],
        `the hotel block vanished from the printed call sheet in ${zone}`,
      );
    }
  });

  /**
   * The regression proper, and worth being precise about because the obvious
   * story is wrong: a UTC slice applied to BOTH sides of the comparison is
   * self-consistent for the noon-UTC dates every writer stores, so it does not
   * drop anything on its own.
   *
   * What does drop is a check-in that is not a bare calendar date. checkInAt is
   * a DateTime, and a stay entered with an evening arrival stores a real
   * instant: 7pm on the shoot day west of UTC is already TOMORROW in UTC. The
   * old slice then read the check-in as starting the day after the shoot day,
   * skipped it, and the Hotel block disappeared from the printed sheet. Reading
   * both sides in the workspace's zone puts the arrival back on the day the
   * crew actually arrives.
   */
  test("an evening check-in on the shoot day still prints the hotel", () => {
    // 7pm Pacific on Aug 11, stored as Aug 12 in UTC.
    const eveningArrival = new Date("2026-08-12T02:00:00.000Z");
    const stays = [
      stay({
        checkInAt: eveningArrival,
        checkOutAt: new Date("2026-08-14T12:00:00.000Z"),
      }),
    ];

    withZone("America/Los_Angeles", () => {
      // The setup that makes this a real drop and not a hypothetical: in the
      // workspace's zone the arrival IS the shoot day, and in UTC it is not.
      assert.equal(shootDayKey(eveningArrival), shootDayKey(SHOOT_DATE));
      assert.notEqual(
        eveningArrival.toISOString().slice(0, 10),
        SHOOT_DATE.toISOString().slice(0, 10),
        "the fixture no longer differs between the two calendars, so this " +
          "test can no longer detect the regression",
      );

      assert.deepEqual(
        hotelsForShootDay(SHOOT_DATE, stays).map((h) => h.propertyName),
        ["The Joule"],
        "the crew's hotel was dropped from the printed call sheet",
      );
    });
  });

  test("an evening checkout on the shoot day still prints the hotel", () => {
    // Crew check out the evening of the last shoot day; stored as the next
    // day in UTC, which the old slice happened to tolerate. Kept so the
    // inclusive-checkout boundary cannot regress in the other direction.
    const stays = [
      stay({
        checkInAt: new Date("2026-08-09T12:00:00.000Z"),
        checkOutAt: new Date("2026-08-12T02:00:00.000Z"),
      }),
    ];
    withZone("America/Los_Angeles", () => {
      assert.deepEqual(
        hotelsForShootDay(SHOOT_DATE, stays).map((h) => h.propertyName),
        ["The Joule"],
      );
    });
  });

  test("a stay with a TBD checkout is printed as open-ended, not dropped", () => {
    const hotels = hotelsForShootDay(SHOOT_DATE, [stay({ checkOutAt: null })]);
    assert.deepEqual(hotels.map((h) => h.propertyName), ["The Joule"]);
  });

  test("a stay with no check-in at all has nothing to place, so it is left out", () => {
    assert.deepEqual(hotelsForShootDay(SHOOT_DATE, [stay({ checkInAt: null })]), []);
  });

  test("stays that do not cover the shoot day stay off the sheet", () => {
    const before = stay({
      checkInAt: new Date("2026-08-05T12:00:00.000Z"),
      checkOutAt: new Date("2026-08-07T12:00:00.000Z"),
    });
    const after = stay({
      checkInAt: new Date("2026-08-20T12:00:00.000Z"),
      checkOutAt: new Date("2026-08-22T12:00:00.000Z"),
    });
    assert.deepEqual(hotelsForShootDay(SHOOT_DATE, [before, after]), []);
  });

  test("check-in day and check-out day both count as nights on the sheet", () => {
    const arrival = stay({
      hotelName: "Arrival",
      checkInAt: SHOOT_DATE,
      checkOutAt: new Date("2026-08-13T12:00:00.000Z"),
    });
    const departure = stay({
      hotelName: "Departure",
      checkInAt: new Date("2026-08-09T12:00:00.000Z"),
      checkOutAt: SHOOT_DATE,
    });
    assert.deepEqual(
      hotelsForShootDay(SHOOT_DATE, [arrival, departure]).map((h) => h.propertyName),
      ["Arrival", "Departure"],
    );
  });

  test("five crew at one property print one row", () => {
    const rows = Array.from({ length: 5 }, () => stay());
    assert.equal(hotelsForShootDay(SHOOT_DATE, rows).length, 1);
  });

  test("same hotel name at a different address is a different property", () => {
    const rows = [stay(), stay({ address: "2440 Victory Park Ln" })];
    assert.equal(hotelsForShootDay(SHOOT_DATE, rows).length, 2);
  });

  test("property matching ignores case and keeps the first row's casing", () => {
    const rows = [stay(), stay({ hotelName: "THE JOULE" })];
    const hotels = hotelsForShootDay(SHOOT_DATE, rows);
    assert.equal(hotels.length, 1);
    assert.equal(hotels[0]!.propertyName, "The Joule");
  });
});

describe("the printed call sheet keeps one calendar", () => {
  test("the print body resolves the workspace zone and reuses it everywhere", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("lib/call-sheet-print.tsx", "utf8");

    // The lodging window goes through the shared selector, never a UTC slice.
    // Comments are stripped first: this file explains the old slice by name.
    const code = source
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n");
    assert.match(source, /hotelsForShootDay\(callSheet\.shootDate, lodgingRows\)/);
    assert.doesNotMatch(
      code,
      /toISOString\(\)\.slice\(0, 10\)/,
      "a UTC calendar day is back in the printed call sheet",
    );

    // The re-entered tenant scope carries the workspace zone, or every date on
    // this document silently falls back to UTC.
    assert.match(source, /getTenantTimeZone/);
    assert.match(source, /withTenant\(\{ tenantId, timezone: timeZone \}/);

    // The printed "Date" cell and the Advance Schedule dates use that zone, so
    // they agree with the "Day N of M" label, which resolves through
    // shootDayKey.
    assert.match(source, /formatShootDate\(callSheet\.shootDate, timeZone\)/);
    assert.match(source, /formatShootDate\(d\.shootDate, timeZone\)/);
  });

  test("the talent call sheet and public shoot-day schedule do the same", async () => {
    const { readFileSync } = await import("node:fs");
    const talent = readFileSync("lib/talent-call-sheet-print.tsx", "utf8");
    assert.match(talent, /getTenantTimeZone/);
    assert.match(talent, /formatShootDate\(tcs\.shootDate, timeZone\)/);

    const sds = readFileSync("app/sds/[token]/page.tsx", "utf8");
    assert.match(sds, /getTenantTimeZone/);
    assert.match(sds, /formatShootDate\(schedule\.scheduleDay\.date, timeZone\)/);
  });

  test("outbound call-sheet emails render the workspace day, not UTC", async () => {
    const { readFileSync } = await import("node:fs");
    for (const path of [
      "app/api/production/callsheets/[id]/send/route.ts",
      "app/api/production/talent-callsheets/[id]/send/route.ts",
      "app/api/production/shoot-day-schedules/[id]/send/route.ts",
    ]) {
      const source = readFileSync(path, "utf8");
      assert.match(source, /getTenantTimeZone\(\)/, `${path} still renders in a fixed zone`);
      assert.doesNotMatch(
        source,
        /timeZone: "UTC"/,
        `${path} still pins UTC in an email crew read`,
      );
    }
  });
});

describe("the shared admin date formatter", () => {
  test("formatAdminDate renders the workspace zone, not UTC", async () => {
    const { formatAdminDate, formatAdminDateTime } = await import("../../lib/dates");
    // 1am UTC on the 12th is still the evening of the 11th in Dallas. This is
    // the exact off-by-one that made a printed estimate's "valid until" and a
    // client's own calendar disagree.
    const lateNight = new Date("2026-08-12T01:00:00.000Z");
    withZone("America/Los_Angeles", () => {
      assert.match(formatAdminDate(lateNight), /Aug 11, 2026/);
      assert.match(formatAdminDateTime(lateNight), /Aug 11, 2026/);
    });
    withZone("UTC", () => {
      assert.match(formatAdminDate(lateNight), /Aug 12, 2026/);
    });
    // An explicit timeZone still wins, for values that really are UTC
    // wall-clock being echoed back.
    withZone("America/Los_Angeles", () => {
      assert.match(formatAdminDate(lateNight, { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }), /Aug 12, 2026/);
    });
  });

  test("the formatter cache does not leak one workspace's zone into another", async () => {
    const { formatAdminDate } = await import("../../lib/dates");
    const lateNight = new Date("2026-08-12T01:00:00.000Z");
    const west = withZone("America/Los_Angeles", () => formatAdminDate(lateNight));
    const utc = withZone("UTC", () => formatAdminDate(lateNight));
    const westAgain = withZone("America/Los_Angeles", () => formatAdminDate(lateNight));
    assert.notEqual(west, utc, "two zones produced the same day, so the cache is keyed wrong");
    assert.equal(west, westAgain);
  });
});
