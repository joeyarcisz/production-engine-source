/**
 * The Crew tab (ProjectCrew: who, role, rate, status) and the Bookings section
 * (Booking: which dates, locked rate) were built in different phases and never
 * met. Booking a gaffer for three days left the roster reading "Set status" or
 * missing them entirely, and the roster never showed a single date. This is
 * the contract that joins them:
 *
 *  1. Booking a crew member writes the roster: a missing row is created marked
 *     booked with the booking's rate; a suggested or held row becomes booked;
 *     paid and cancelled rows are the producer's decisions and stay put.
 *  2. Roster rows carry their active bookings on this project; cancelled
 *     bookings drop out.
 *  3. The Crew tab prints those dates and refreshes when the form below books
 *     someone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("booked dates print as calendar days read in UTC", async () => {
  const { formatBookedDates } = await import("../../lib/project-crew-dates");
  assert.equal(
    formatBookedDates([{ id: "a", startDate: "2026-03-03T00:00:00.000Z", endDate: "2026-03-05T23:59:59.999Z" }]),
    "Mar 3 to Mar 5",
  );
  assert.equal(
    formatBookedDates([{ id: "a", startDate: "2026-03-03T00:00:00.000Z", endDate: "2026-03-03T23:59:59.999Z" }]),
    "Mar 3",
    "a one-day window is one day, not a range to itself",
  );
  assert.equal(
    formatBookedDates([
      { id: "a", startDate: "2026-03-03T00:00:00.000Z", endDate: "2026-03-05T23:59:59.999Z" },
      { id: "b", startDate: "2026-03-12T00:00:00.000Z", endDate: null },
    ]),
    "Mar 3 to Mar 5, Mar 12",
  );
});

test("the bookings POST writes the roster inside the booking's transaction", () => {
  const route = read("app/api/production/projects/[id]/bookings/route.ts");
  assert.match(route, /ensureRosterRowForBooking\(tx,/, "the roster row lands with the booking or not at all");
  assert.match(route, /roster\?\.outcome === "created"[\s\S]*syncProjectCrewToBudgetLine/, "a roster row created here gets the same budget line the Crew tab's POST gives it");
});

test("the roster read paths attach bookings and the Crew tab shows them", () => {
  assert.match(read("app/api/production/projects/[id]/crew/route.ts"), /attachCrewBookings\(id, crew\)/);
  assert.match(read("app/app/production/projects/[id]/page.tsx"), /attachCrewBookings\(project\.id, project\.projectCrew/);
  const tab = read("app/app/production/projects/[id]/tabs/CrewTab.tsx");
  assert.match(tab, />\s*Dates\s*<\/th>/, "the roster has a Dates column");
  assert.match(tab, /formatBookedDates\(c\.bookings\)/);
  assert.match(tab, /No dates booked/, "a directory crew member with no booking says so");
  assert.match(tab, /<BookingsTab projectId=\{projectId\} onCreated=\{\(\) => onUpdate\(\)\} \/>/, "booking someone below refreshes the roster above");
  assert.match(read("app/app/production/projects/[id]/tabs/bookings/BookingsSection.tsx"), /onCreated\?\.\(newBooking\)/);
});

test("booking a crew member writes the roster, and the roster reads its bookings", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the roster-meets-bookings proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { ensureRosterRowForBooking, attachCrewBookings } = await import("../../lib/project-crew-booking-link");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "roster-meets", name: "Roster Meets" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Unassigned", isDefault: true } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const gaffer = await prismaUnsafe.crewMember.create({
      data: { tenantId: tenant.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 65000, kitFeeCents: 15000 },
    });
    const crewInput = { id: gaffer.id, name: gaffer.name, role: gaffer.role, dayRateCents: gaffer.dayRateCents, kitFeeCents: gaffer.kitFeeCents };

    // (1a) Not on the roster: booking her adds her, booked, at the booked rate.
    const first = await asTenant(() =>
      prisma.$transaction((tx) => ensureRosterRowForBooking(tx, { tenantId: tenant.id, projectId: project.id, crewMember: crewInput, rateCents: 70000 })),
    );
    assert.equal(first.outcome, "created");
    const row = await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id: first.projectCrewId } });
    assert.equal(row.crewMemberId, gaffer.id);
    assert.equal(row.bookingStatus, "booked");
    assert.equal(row.dayRateCents, 70000, "the rate locked on the booking is the roster rate");
    assert.equal(row.kitFeeCents, 15000, "the kit fee comes from the directory card");
    assert.equal(row.name, "Rosa Delgado");
    assert.equal(row.role, "Gaffer");

    // (1b) Booking her again does not add a second row.
    const again = await asTenant(() =>
      prisma.$transaction((tx) => ensureRosterRowForBooking(tx, { tenantId: tenant.id, projectId: project.id, crewMember: crewInput, rateCents: 70000 })),
    );
    assert.equal(again.outcome, "unchanged");
    assert.equal(again.projectCrewId, first.projectCrewId);
    assert.equal(await prismaUnsafe.projectCrew.count({ where: { projectId: project.id } }), 1);

    // (1c) A held row becomes booked; a paid row stays paid.
    await prismaUnsafe.projectCrew.update({ where: { id: first.projectCrewId }, data: { bookingStatus: "held" } });
    const fromHeld = await asTenant(() =>
      prisma.$transaction((tx) => ensureRosterRowForBooking(tx, { tenantId: tenant.id, projectId: project.id, crewMember: crewInput, rateCents: null })),
    );
    assert.equal(fromHeld.outcome, "marked_booked");
    assert.equal((await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id: first.projectCrewId } })).bookingStatus, "booked");
    await prismaUnsafe.projectCrew.update({ where: { id: first.projectCrewId }, data: { bookingStatus: "paid" } });
    const fromPaid = await asTenant(() =>
      prisma.$transaction((tx) => ensureRosterRowForBooking(tx, { tenantId: tenant.id, projectId: project.id, crewMember: crewInput, rateCents: null })),
    );
    assert.equal(fromPaid.outcome, "unchanged");
    assert.equal((await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id: first.projectCrewId } })).bookingStatus, "paid", "a paid row is the producer's decision");

    // (2) The roster reads active bookings on this project and drops cancelled ones.
    const active = await prismaUnsafe.booking.create({
      data: { tenantId: tenant.id, projectId: project.id, resourceType: "PERSON", crewMemberId: gaffer.id, startsAt: new Date("2026-03-03T00:00:00.000Z"), endsAt: new Date("2026-03-05T23:59:59.999Z"), currency: "USD" },
    });
    await prismaUnsafe.booking.create({
      data: { tenantId: tenant.id, projectId: project.id, resourceType: "PERSON", crewMemberId: gaffer.id, startsAt: new Date("2026-04-01T00:00:00.000Z"), endsAt: new Date("2026-04-01T23:59:59.999Z"), currency: "USD", cancelledAt: new Date() },
    });
    const otherProject = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Other" } });
    await prismaUnsafe.booking.create({
      data: { tenantId: tenant.id, projectId: otherProject.id, resourceType: "PERSON", crewMemberId: gaffer.id, startsAt: new Date("2026-05-01T00:00:00.000Z"), endsAt: new Date("2026-05-01T23:59:59.999Z"), currency: "USD" },
    });
    const handAdded = await prismaUnsafe.projectCrew.create({ data: { tenantId: tenant.id, projectId: project.id, name: "Walk-on", role: "PA" } });

    const rows = await asTenant(() =>
      attachCrewBookings(project.id, [
        { id: first.projectCrewId, crewMemberId: gaffer.id },
        { id: handAdded.id, crewMemberId: null },
      ]),
    );
    assert.deepEqual(
      rows[0].bookings,
      [{ id: active.id, startDate: "2026-03-03T00:00:00.000Z", endDate: "2026-03-05T23:59:59.999Z" }],
      "only the active booking on this project reaches the roster row",
    );
    assert.deepEqual(rows[1].bookings, [], "a hand-added row with no directory link has no bookings to show");
  } finally {
    await db.stop();
  }
});
