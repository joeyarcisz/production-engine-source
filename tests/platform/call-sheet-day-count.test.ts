/**
 * A call sheet tells the crew which day of the shoot they are standing in and
 * what happens tomorrow. Both numbers came from the wrong table.
 *
 * "Day N of M" and the Advance Schedule block counted CALL SHEETS. A call
 * sheet is a document ABOUT a shoot day, not the shoot day itself, so on a
 * three-day job with one sheet built the printed sheet said "Day 1 of 1" and
 * the Advance Schedule was empty, which reads as "the shoot is over". The
 * producer's editor said the same thing from its own duplicate copy of the
 * same wrong query. Both now derive from ScheduleDay via lib/call-sheet-days.
 *
 * The reported scenario is the test: three ScheduleDays, one CallSheet on
 * day 1. The rendered document must say "1 of 3" and list days 2 and 3.
 *
 * lib/call-sheet-print.tsx renders BOTH the producer's preview and the public
 * /cs/[token] page the crew open on their phones, so one assertion covers the
 * office copy and the copy on set. The token route's own tenant seam is
 * covered by tests/platform/call-sheet-preview-scope.test.ts; this suite
 * renders the shared body inside the same withTenant scope that route enters.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";
import { deleteTenant } from "../../scripts/delete-tenant";

describe("shoot-day ordering and labelling", () => {
  test("day numbers come from the shoot days, not from how many exist", async () => {
    const { buildShootDays, shootDayLabel, daysAfter, findShootDayForCallSheet } =
      await import("../../lib/call-sheet-days");
    const base = {
      scheduleDayId: null,
      callTime: null,
      wrapTime: null,
      locationName: null,
      locationAddress: null,
      locationId: null,
      callSheetStatus: null,
    };
    const days = buildShootDays([
      { ...base, key: "d3", date: new Date("2026-08-13T12:00:00Z"), callSheetId: null },
      { ...base, key: "d1", date: new Date("2026-08-11T12:00:00Z"), callSheetId: "cs1" },
      { ...base, key: "d2", date: new Date("2026-08-12T12:00:00Z"), callSheetId: null },
    ]);
    assert.deepEqual(
      days.map((d) => [d.dayNumber, d.key]),
      [
        [1, "d1"],
        [2, "d2"],
        [3, "d3"],
      ],
    );
    assert.equal(shootDayLabel(days, "cs1"), "1 of 3");
    assert.equal(
      daysAfter(days, findShootDayForCallSheet(days, "cs1")!.dayNumber).length,
      2,
    );
  });

  test("says nothing rather than something false when the sheet is not a shoot day", async () => {
    const { buildShootDays, shootDayLabel } = await import(
      "../../lib/call-sheet-days"
    );
    const days = buildShootDays([]);
    assert.equal(
      shootDayLabel(days, "cs-unknown"),
      null,
      'an unplaceable call sheet must omit the Day cell, never claim "1 of 1"',
    );
  });

  test("two days on the same date keep a stable order", async () => {
    const { buildShootDays } = await import("../../lib/call-sheet-days");
    const base = {
      scheduleDayId: null,
      callSheetId: null,
      callTime: null,
      wrapTime: null,
      locationName: null,
      locationAddress: null,
      locationId: null,
      callSheetStatus: null,
    };
    const date = new Date("2026-08-11T12:00:00Z");
    const forward = buildShootDays([
      { ...base, key: "b", date },
      { ...base, key: "a", date },
    ]);
    const reversed = buildShootDays([
      { ...base, key: "a", date },
      { ...base, key: "b", date },
    ]);
    assert.deepEqual(
      forward.map((d) => d.key),
      reversed.map((d) => d.key),
    );
  });
});

describe("shoot dates keep their calendar day outside UTC", () => {
  /**
   * The known bug class in this codebase: `toISOString().slice(0, 10)` renders
   * the UTC day, which is not the day the producer was on set. Every writer
   * anchors a shoot date at noon UTC (`new Date(body.shootDate + "T12:00:00Z")`,
   * app/api/production/callsheets/route.ts), so the tenant-zone rendering used
   * by shootDayKey holds for any offset strictly under 12h. A midnight-UTC value is
   * the failure this convention exists to prevent, and it is asserted below so
   * the convention cannot be quietly abandoned.
   */
  test("noon-UTC shoot dates read as the same calendar day in every workspace zone", async () => {
    const { setAdminTimeZoneResolver } = await import("../../lib/dates");
    const { shootDayKey } = await import("../../lib/call-sheet-days");
    const shootDate = new Date("2026-08-11T12:00:00.000Z");
    try {
      for (const zone of [
        "UTC",
        "America/Los_Angeles", // UTC-7, the far west edge
        "Pacific/Honolulu", // UTC-10
        "Asia/Tokyo", // UTC+9
        "Pacific/Noumea", // UTC+11, the far east edge that still holds
      ]) {
        setAdminTimeZoneResolver(() => zone);
        assert.equal(
          shootDayKey(shootDate),
          "2026-08-11",
          `shoot date slipped a calendar day in ${zone}`,
        );
      }

      // Two counter-cases, so the fix is not read as "any timestamp is safe".
      // A legacy midnight-UTC row DOES slip west of UTC. This is why every
      // writer anchors at noon.
      setAdminTimeZoneResolver(() => "America/Los_Angeles");
      assert.equal(
        shootDayKey(new Date("2026-08-11T00:00:00.000Z")),
        "2026-08-10",
      );
      // And the noon anchor only buys strictly less than 12h of offset. A
      // workspace at UTC+12 or further east reads a noon-UTC date as the next
      // day. The printed sheet now renders every date in the workspace's own
      // zone, so this shifts consistently rather than splitting the document
      // across two calendars, but the limit is real and belongs on the record
      // rather than in a comment nobody tests.
      setAdminTimeZoneResolver(() => "Asia/Kamchatka"); // UTC+12
      assert.equal(shootDayKey(shootDate), "2026-08-12");
    } finally {
      setAdminTimeZoneResolver(() => "UTC");
    }
  });
});

describe("a three-day shoot with one call sheet built", () => {
  let db: EphemeralDb | null = null;

  before(async () => {
    db = await startDatabase();
    if (db) {
      // Prisma resolves its datasource from these, not DATABASE_URL.
      process.env.POSTGRES_PRISMA_URL = db.url;
      process.env.POSTGRES_URL_NON_POOLING = db.url;
    }
  });

  after(async () => {
    await db?.stop();
  });

  test("prints Day 1 of 3 and advances to days 2 and 3", async (t) => {
    if (!db) {
      t.skip("no database available; set TEST_DATABASE_URL");
      return;
    }
    const [
      { prismaUnsafe },
      { withTenant },
      { createElement },
      { renderToStaticMarkup },
      printMod,
    ] = await Promise.all([
      import("../../lib/prisma"),
      import("../../lib/tenant-context"),
      import("react"),
      import("react-dom/server"),
      import("../../lib/call-sheet-print"),
    ]);

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `cs-days-${Date.now()}`, name: "Day Count Co" },
    });
    const tenantId = tenant.id;

    const { callSheetId, projectId } = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar Home Energy" },
      });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Three Day Job" },
      });
      // Three shoot days on the project schedule.
      const scheduleDays = [];
      for (const [i, date] of [
        "2026-08-11",
        "2026-08-12",
        "2026-08-13",
      ].entries()) {
        scheduleDays.push(
          await prisma.scheduleDay.create({
            data: {
              tenantId,
              projectId: project.id,
              date: new Date(`${date}T12:00:00.000Z`),
              startTime: "07:00",
              wrapTime: "19:00",
              locationName: `Stage ${i + 1}`,
            },
          }),
        );
      }
      // Exactly one call sheet, on day 1. This is the reported scenario.
      const sheet = await prisma.callSheet.create({
        data: {
          tenantId,
          projectId: project.id,
          scheduleDayId: scheduleDays[0].id,
          shootDate: new Date("2026-08-11T12:00:00.000Z"),
          callTime: "07:00",
          locationName: "Stage 1",
        },
      });
      return { callSheetId: sheet.id, projectId: project.id };
    });

    const html = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const callSheet = await prisma.callSheet.findFirst({
        where: { id: callSheetId },
        include: printMod.CALL_SHEET_PRINT_INCLUDE,
      });
      assert.ok(callSheet, "seeded call sheet did not load");
      const element = await printMod.CallSheetPrintBody({
        callSheet: callSheet!,
        brand: {
          companyName: "Day Count Co",
          legalName: null,
          logoUrl: null,
          accentColor: null,
          email: null,
          showPoweredByOnPublicPages: false,
        },
      });
      return renderToStaticMarkup(
        createElement(function Wrapper() {
          return element;
        }),
      );
    });

    assert.ok(
      html.includes("1 of 3"),
      'printed call sheet must say "1 of 3" on a three-day shoot. ' +
        `It said ${/>(\d+ of \d+)</.exec(html)?.[1] ?? "nothing"}. ` +
        "Counting call sheets instead of shoot days made this read 1 of 1.",
    );
    assert.ok(
      !html.includes("1 of 1"),
      'printed call sheet still claims "1 of 1" on a three-day shoot',
    );
    assert.ok(
      html.includes("Advance Schedule"),
      "Advance Schedule block is missing; crew cannot see tomorrow",
    );
    for (const day of ["Day 2", "Day 3"]) {
      assert.ok(
        html.includes(day),
        `Advance Schedule does not list ${day}. Days without a call sheet are ` +
          "exactly the days crew still need warned about.",
      );
    }
    assert.ok(
      html.includes("Aug 12") && html.includes("Aug 13"),
      "Advance Schedule does not carry the dates of days 2 and 3",
    );
    assert.ok(
      html.includes("Call sheet not issued yet"),
      "a day with no call sheet must say so rather than imply the times are final",
    );

    // The editor's own derivation must agree with the document. It used to be
    // a second, independent copy of the same wrong query.
    const { getProjectShootDays, findShootDayForCallSheet } = await import(
      "../../lib/call-sheet-days"
    );
    const days = await withTenant({ tenantId }, () =>
      getProjectShootDays(projectId),
    );
    assert.equal(days.length, 3);
    assert.equal(findShootDayForCallSheet(days, callSheetId)?.dayNumber, 1);

    await deleteTenant(tenantId);
  });
});
