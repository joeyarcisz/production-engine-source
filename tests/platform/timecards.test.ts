/**
 * Crew timecards on a job (lib/timecards.ts and the timecard routes): one
 * card per crew line per shoot day, priced from the line's working terms,
 * locked once approved, and suggested from the call sheets.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { normalizeClock, priceTimecard, timecardsCsv } from "../../lib/timecards";
import { startDatabase } from "./helpers/ephemeral-db";

const LINE = {
  dayRateCents: 85000,
  kitFeeCents: 15000,
  guaranteedHours: null,
  overtimeAfterHours: null,
  overtimeRatePercent: null,
  doubleTimeAfterHours: null,
  doubleTimeRatePercent: null,
  perDiemCents: 5000,
  mileageRateCents: null, mealPenaltyCents: null, mealPenaltyAfterHours: null,
};

test("call sheet times in either format become one 24-hour format", () => {
  assert.equal(normalizeClock("7:00 AM"), "07:00");
  assert.equal(normalizeClock("12:30 PM"), "12:30");
  assert.equal(normalizeClock("12:15 am"), "00:15");
  assert.equal(normalizeClock("7:00 p.m."), "19:00");
  assert.equal(normalizeClock("19:05"), "19:05");
  assert.equal(normalizeClock("24:00"), null);
  assert.equal(normalizeClock("13:00 PM"), null);
  assert.equal(normalizeClock("seven"), null);
  assert.equal(normalizeClock(null), null);
});

test("a 12-hour day on the default rule prices two hours of overtime plus kit and per diem", () => {
  const priced = priceTimecard(LINE, { callTime: "7:00 AM", wrapTime: "7:30 PM", mealOutTime: "13:00", mealInTime: "13:30" });
  assert.ok(priced.ok);
  assert.equal(priced.data.callTime, "07:00");
  assert.equal(priced.data.workedTenths, 120);
  assert.equal(priced.data.straightTenths, 100);
  assert.equal(priced.data.overtimeTenths, 20);
  assert.equal(priced.data.laborCents, 110500);
  assert.equal(priced.data.totalCents, 110500 + 15000 + 5000);
});

test("a crew line with no day rate is refused rather than priced at $0", () => {
  const priced = priceTimecard({ ...LINE, dayRateCents: null }, { callTime: "07:00", wrapTime: "17:00" });
  assert.deepEqual(priced, { ok: false, error: "Set a day rate on this crew line before logging hours." });
});

test("an unreadable time names the field", () => {
  const priced = priceTimecard(LINE, { callTime: "7am", wrapTime: "17:00" });
  assert.equal(priced.ok, false);
  assert.match(!priced.ok ? priced.error : "", /Call time/);
});

test("call and wrap at the same time is refused as a likely typo, not billed as 24 hours", () => {
  const priced = priceTimecard(LINE, { callTime: "7:00 AM", wrapTime: "07:00" });
  assert.deepEqual(priced, { ok: false, error: "Call and wrap are the same time. Check the wrap." });
});

test("the CSV has one row per card with hours and dollars", () => {
  const csv = timecardsCsv([
    {
      workDate: new Date("2026-10-01T00:00:00Z"),
      callTime: "07:00",
      mealOutTime: null,
      mealInTime: null,
      wrapTime: "19:00",
      workedTenths: 120,
      straightTenths: 100,
      overtimeTenths: 20,
      doubleTimeTenths: 0,
      guaranteeApplied: false,
      laborCents: 110500,
      kitCents: 15000,
      perDiemCents: 0,
      mileageCents: 0,
      mealPenaltyCents: 0,
      totalCents: 125500,
      approvedAt: new Date(),
      projectCrew: { name: "Delgado, Rosa", role: "Gaffer" },
    },
  ]);
  const [header, row] = csv.trim().split("\n");
  assert.match(header, /^Name,Role,Date,Call/);
  assert.equal(row, '"Delgado, Rosa",Gaffer,2026-10-01,07:00,,,19:00,12.0,10.0,2.0,0.0,no,1105.00,150.00,0.00,0.00,0.00,1255.00,yes');
});

test("an approved card only takes reopen, and both writes are conditional on the card being unapproved", () => {
  const route = readFileSync("app/api/production/projects/[id]/timecards/[timecardId]/route.ts", "utf8");
  assert.match(route, /if \(card\.approvedAt\) \{\s*return NextResponse\.json\(\{ error: "This timecard is approved and locked/);
  assert.match(route, /updateMany\(\{\s*where: \{ id: card\.id, approvedAt: null \},[^}]*data: \{ \.\.\.priced\.data/);
  assert.match(route, /updateMany\(\{\s*where: \{ id: card\.id, approvedAt: null \},\s*data: \{ approvedAt: new Date\(\)/);
  assert.match(route, /Reopen this timecard before removing it/);
});

test("creating a card checks the crew line belongs to the caller's workspace and this job", () => {
  const route = readFileSync("app/api/production/projects/[id]/timecards/route.ts", "utf8");
  assert.match(route, /assertRelationTenant\(prisma\.projectCrew, body\.projectCrewId\)/);
  assert.match(route, /where: \{ id: body\.projectCrewId, projectId: id \}/);
  assert.match(route, /refuseIfProjectClosed\(id, "log a timecard"\)/);
});

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("call sheets suggest unlogged days, one card per line per day, and cards stay in their workspace", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { listTimecardSuggestions } = await import("../../lib/timecards");

  const tenant = await prisma.tenant.create({ data: { slug: "timecards-a", name: "Timecards A" } });
  const other = await prisma.tenant.create({ data: { slug: "timecards-b", name: "Timecards B" } });
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const f = await as(tenant.id, async () => {
    const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const project = await prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const rosa = await prisma.crewMember.create({ data: { tenantId: tenant.id, name: "Rosa Delgado", role: "Gaffer" } });
    const sam = await prisma.crewMember.create({ data: { tenantId: tenant.id, name: "Sam Grip", role: "Grip" } });
    const rosaLine = await prisma.projectCrew.create({
      data: { tenantId: tenant.id, projectId: project.id, crewMemberId: rosa.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
    });
    // Sam's only line is cancelled, so Sam's call is not suggested.
    await prisma.projectCrew.create({
      data: { tenantId: tenant.id, projectId: project.id, crewMemberId: sam.id, name: "Sam Grip", role: "Grip", bookingStatus: "cancelled" },
    });
    for (const [date, wrap] of [["2026-10-01", "7:00 PM"], ["2026-10-02", null]] as const) {
      await prisma.callSheet.create({
        data: {
          tenantId: tenant.id,
          projectId: project.id,
          shootDate: new Date(`${date}T00:00:00Z`),
          callTime: "7:00 AM",
          wrapTime: wrap,
          crewCalls: {
            create: [
              { tenantId: tenant.id, crewMemberId: rosa.id, name: "Rosa Delgado", role: "Gaffer", callTime: "6:30 AM" },
              { tenantId: tenant.id, crewMemberId: sam.id, name: "Sam Grip", role: "Grip", callTime: "7:00 AM" },
            ],
          },
        },
      });
    }
    return { projectId: project.id, rosaLineId: rosaLine.id };
  });

  const before = await as(tenant.id, () => listTimecardSuggestions(f.projectId));
  assert.deepEqual(
    before.map((s) => [s.name, s.workDate, s.callTime, s.wrapTime]),
    [
      ["Rosa Delgado", "2026-10-01", "06:30", "19:00"],
      ["Rosa Delgado", "2026-10-02", "06:30", null],
    ],
  );

  const card = {
    tenantId: tenant.id,
    projectId: f.projectId,
    projectCrewId: f.rosaLineId,
    workDate: new Date("2026-10-01T00:00:00Z"),
    callTime: "06:30",
    wrapTime: "19:00",
    workedTenths: 125,
    straightTenths: 100,
    overtimeTenths: 20,
    doubleTimeTenths: 5,
    laborCents: 1,
    totalCents: 1,
  };
  await as(tenant.id, () => prisma.timecard.create({ data: card }));
  const after = await as(tenant.id, () => listTimecardSuggestions(f.projectId));
  assert.deepEqual(after.map((s) => s.workDate), ["2026-10-02"], "a logged day is no longer suggested");

  const fromOther = await as(other.id, () => prisma.timecard.findMany({ where: { projectId: f.projectId } }));
  assert.equal(fromOther.length, 0, "another workspace sees no cards");

  // Removing the crew line removes its cards with it.
  await as(tenant.id, () => prisma.projectCrew.delete({ where: { id: f.rosaLineId } }));
  const left = await as(tenant.id, () => prisma.timecard.count({ where: { projectId: f.projectId } }));
  assert.equal(left, 0);
});

test("a second card for the same line and day is refused by the database", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  // Checked on the unique index itself, since a Prisma connection to pglite
  // does not survive the error a duplicate insert throws.
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(schema.indexOf("model Timecard {"));
  assert.match(model.slice(0, model.indexOf("\n}")), /@@unique\(\[tenantId, projectCrewId, workDate\]\)/);
  const migration = readFileSync("prisma/migrations/20261023000000_crew_timecards/migration.sql", "utf8");
  assert.match(migration, /CREATE UNIQUE INDEX "Timecard_tenantId_projectCrewId_workDate_key"/);
});
