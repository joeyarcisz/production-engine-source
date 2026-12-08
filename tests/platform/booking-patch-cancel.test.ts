/**
 * PATCH /api/projects/[projectId]/bookings/[bookingId] must cancel a
 * booking's commitment the same way the dedicated cancel route does
 * (lib/crew-pay-supersession.ts, lib/booking-resource.ts).
 *
 * Before this, PATCH accepted status "CANCELLED" but called
 * recordBookingCommitment's upsert, which leaves the booking's committed
 * ledger row live. PATCH also never set cancelledAt, so a later PATCH on an
 * already-cancelled booking (editing notes) revived the voided row.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";

import { startDatabase } from "./helpers/ephemeral-db";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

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

test("bookingCancellationFields", async () => {
  const { bookingCancellationFields } = await import("../../lib/booking-resource");
  const now = new Date("2026-09-26T12:00:00Z");

  assert.deepEqual(
    bookingCancellationFields("BOOKED", "CANCELLED", now),
    { cancelledAt: now },
    "moving to CANCELLED sets cancelledAt",
  );
  assert.deepEqual(
    bookingCancellationFields("CANCELLED", "CANCELLED", now),
    {},
    "unchanged status is a no-op",
  );
  assert.deepEqual(
    bookingCancellationFields("CANCELLED", "BOOKED", now),
    { cancelledAt: null, cancellationReason: null },
    "moving off CANCELLED clears both fields",
  );
  assert.deepEqual(
    bookingCancellationFields("BOOKED", "CONFIRMED", now),
    {},
    "moving between non-cancelled statuses is a no-op",
  );
  assert.deepEqual(
    bookingCancellationFields("BOOKED", undefined, now),
    {},
    "no status in the request is a no-op",
  );
});

test("PATCH calls bookingCancellationFields and recordBookingCommitment", () => {
  const source = readFileSync(
    "app/api/projects/[projectId]/bookings/[bookingId]/route.ts",
    "utf8",
  );
  assert.match(source, /bookingCancellationFields\(/);
  assert.match(source, /recordBookingCommitment\(/);
});

test("cancelling a booking through PATCH voids its commitment, and editing it after does not revive it", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { computeEFC } = await import("../../lib/efc");
  const { bookingCancellationFields } = await import("../../lib/booking-resource");
  const { syncProjectCrewPaymentCost } = await import("../../lib/crew-payment-cost");
  const { recordBookingCommitment, CREW_PAY_SETTLES_BOOKING_REASON } = await import(
    "../../lib/crew-pay-supersession"
  );

  const tenant = await prisma.tenant.create({ data: { slug: "booking-patch-cancel", name: "Booking Patch Cancel" } });
  const tenantId = tenant.id;
  const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const f = await as(async () => {
    const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
    await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
    const gaffer = await prisma.crewMember.create({ data: { tenantId, name: "Rosa Delgado", role: "Gaffer" } });
    const roster = await prisma.projectCrew.create({
      data: { tenantId, projectId: project.id, crewMemberId: gaffer.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 70_000, bookingStatus: "booked" },
    });
    const booking = await prisma.booking.create({
      data: { tenantId, projectId: project.id, resourceType: "PERSON", crewMemberId: gaffer.id, rateCents: 70_000 },
    });
    await recordBookingCommitment(booking, "Booking Rosa Delgado");
    return { project, gaffer, roster, booking };
  });

  const committed = async () => Math.round((await as(() => computeEFC(f.project.id))).committed * 100);
  const row = () => as(() => prisma.commitmentLedgerEntry.findFirstOrThrow({ where: { sourceType: "booking", sourceId: f.booking.id } }));

  // What PATCH now does: a tx.booking.update carrying bookingCancellationFields,
  // then recordBookingCommitment on the updated row.
  const patch = (status: "BOOKED" | "CANCELLED", notes?: string) =>
    as(() =>
      prisma.$transaction(async (tx) => {
        const old = await tx.booking.findFirstOrThrow({ where: { id: f.booking.id } });
        const booking = await tx.booking.update({
          where: { id: old.id },
          data: {
            ...(notes !== undefined ? { notes } : {}),
            status,
            ...bookingCancellationFields(old.status, status, new Date()),
          },
        });
        await recordBookingCommitment(booking, "Booking Rosa Delgado", tx);
        return booking;
      }),
    );

  await t.test("booked, unpaid: the booking is owed", async () => {
    assert.equal(await committed(), 70_000);
  });

  await t.test("PATCH to CANCELLED voids the row and sets cancelledAt", async () => {
    const booking = await patch("CANCELLED");
    assert.ok(booking.cancelledAt);
    assert.equal(await committed(), 0);
    const r = await row();
    assert.ok(r.voidedAt);
    assert.equal(r.voidReason, "Booking cancelled");
  });

  await t.test("editing notes on the cancelled booking keeps it voided", async () => {
    await patch("CANCELLED", "moved to backup date");
    assert.equal(await committed(), 0);
    const r = await row();
    assert.ok(r.voidedAt);
  });

  await t.test("un-cancelling to BOOKED clears cancelledAt and revives the commitment", async () => {
    const booking = await patch("BOOKED");
    assert.equal(booking.cancelledAt, null);
    assert.equal(await committed(), 70_000);
    const r = await row();
    assert.equal(r.voidedAt, null);
  });

  await t.test("once paid pay settles the booking, un-cancelling stays settled", async () => {
    await as(async () => {
      await prisma.projectCrew.update({ where: { id: f.roster.id }, data: { bookingStatus: "paid", dayRateCents: 70_000 } });
      await syncProjectCrewPaymentCost(f.roster.id);
    });
    await patch("CANCELLED");
    await patch("BOOKED");
    await patch("BOOKED", "re-edited");
    assert.equal(await committed(), 0, "paid pay, not the booking, is what's owed");
    const r = await row();
    assert.ok(r.voidedAt);
    assert.equal(r.voidReason, CREW_PAY_SETTLES_BOOKING_REASON);
  });
});
