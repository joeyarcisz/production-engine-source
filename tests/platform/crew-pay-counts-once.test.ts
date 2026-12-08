/**
 * One person's pay on one project counts once (lib/crew-pay-supersession.ts).
 *
 * A crew booking writes a "booking" committed row, marking the roster line
 * paid writes a "project_crew" paid row, and marking the crew bill paid writes
 * a "crew_invoice" paid row. Before this, nothing linked the three: a gaffer
 * paid $850 through both doors, with a $700 booking behind it, forecast
 * $2,400 in EFC and the burn report ($1,700 spent, $700 still owed).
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

test("every writer of a booking, roster-paid or crew-bill-paid row re-asserts who carries the pay", () => {
  const writers: Record<string, RegExp> = {
    "app/api/production/projects/[id]/bookings/route.ts": /recordBookingCommitment\(/,
    "app/api/projects/[projectId]/bookings/[bookingId]/route.ts": /recordBookingCommitment\(/,
    "app/api/pre-pro/holds/[id]/confirm/route.ts": /recordBookingCommitment\(/,
    "lib/crew-payment-cost.ts": /syncCrewPaySupersession\(/,
    "lib/crew-invoice-mark-paid.ts": /syncCrewPaySupersession\(/,
    "lib/quickbooks-sync.ts": /syncCrewPaySupersession\(/,
    "app/api/crew-invoices/[id]/route.ts": /syncCrewPaySupersession\(/,
    "app/api/documents/[id]/route.ts": /syncCrewPaySupersession\(/,
    "app/api/production/projects/[id]/crew/[crewId]/route.ts": /syncCrewPaySupersession\(/,
    "lib/assistant-approval-executors.ts": /syncCrewPaySupersession\(/,
  };
  for (const [file, call] of Object.entries(writers)) {
    const source = readFileSync(file, "utf8");
    assert.match(source, call, `${file} can change one person's pay rows without re-asserting which one counts`);
    assert.doesNotMatch(
      source,
      /writeCommitmentLedgerEntry\(\{[^}]*sourceType: "booking"/,
      `${file} writes a booking commitment directly, which brings a settled one back`,
    );
  }
});

test("a crew member's pay counts once, whichever doors the producer used", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { computeEFC } = await import("../../lib/efc");
  const { computeBurnReport } = await import("../../lib/burn-rate");
  const { voidCommitmentLedgerEntry } = await import("../../lib/commitment-ledger");
  const { syncProjectCrewPaymentCost } = await import("../../lib/crew-payment-cost");
  const { transitionCrewInvoiceToPaid } = await import("../../lib/crew-invoice-mark-paid");
  const { recordBookingCommitment, syncCrewPaySupersession, CREW_BILL_COUNTS_REASON, CREW_PAY_SETTLES_BOOKING_REASON } =
    await import("../../lib/crew-pay-supersession");

  const tenant = await prisma.tenant.create({ data: { slug: "crew-pay-once", name: "Crew Pay Once" } });
  const tenantId = tenant.id;
  const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const f = await as(async () => {
    const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
    const other = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Other job" } });
    await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
    const gaffer = await prisma.crewMember.create({ data: { tenantId, name: "Rosa Delgado", role: "Gaffer" } });
    const grip = await prisma.crewMember.create({ data: { tenantId, name: "Sam Ortiz", role: "Key Grip" } });
    // No call sheets, so the roster line prices one day: $700 + $150 kit = $850.
    const roster = await prisma.projectCrew.create({
      data: { tenantId, projectId: project.id, crewMemberId: gaffer.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 70_000, kitFeeCents: 15_000, bookingStatus: "booked" },
    });
    const booking = await prisma.booking.create({
      data: { tenantId, projectId: project.id, resourceType: "PERSON", crewMemberId: gaffer.id, rateCents: 70_000 },
    });
    await recordBookingCommitment(booking, "Booking Rosa Delgado");
    // Someone else on this job, and Rosa on another job: neither is her pay here.
    const gripBooking = await prisma.booking.create({
      data: { tenantId, projectId: project.id, resourceType: "PERSON", crewMemberId: grip.id, rateCents: 60_000 },
    });
    await recordBookingCommitment(gripBooking, "Booking Sam Ortiz");
    const elsewhere = await prisma.booking.create({
      data: { tenantId, projectId: other.id, resourceType: "PERSON", crewMemberId: gaffer.id, rateCents: 70_000 },
    });
    await recordBookingCommitment(elsewhere, "Booking Rosa Delgado");

    const template = await prisma.documentTemplate.create({
      data: { tenantId, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
    });
    const document = await prisma.document.create({
      data: { tenantId, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { totalPayment: 850 } },
    });
    const bill = await prisma.crewInvoice.create({ data: { tenantId, documentId: document.id, crewMemberId: gaffer.id, status: "SENT" } });
    return { project, other, gaffer, roster, booking, elsewhere, document, bill };
  });

  // [actual, committed] in cents, from EFC and from the burn report.
  const numbers = async (projectId = f.project.id) => {
    const efc = await as(() => computeEFC(projectId));
    const burn = await as(() => computeBurnReport(projectId));
    return {
      efc: [Math.round(efc.actual * 100), Math.round(efc.committed * 100)],
      burn: [Math.round(burn.spendToDate * 100), Math.round(burn.committedToDate * 100)],
    };
  };
  const expect = (actual: number, committed: number) => ({ efc: [actual, committed], burn: [actual, committed] });
  const setRoster = (data: { bookingStatus?: "booked" | "paid"; dayRateCents?: number }) =>
    as(async () => {
      await prisma.projectCrew.update({ where: { id: f.roster.id }, data });
      await syncProjectCrewPaymentCost(f.roster.id);
    });
  const payBill = () =>
    as(() =>
      prisma.$transaction((tx) =>
        transitionCrewInvoiceToPaid(
          tx,
          { id: f.bill.id, crewMemberId: f.gaffer.id, documentId: f.document.id, document: { projectId: f.project.id }, crewMember: { name: "Rosa Delgado" } },
          { amountCents: 85_000, paidAt: new Date("2026-09-20T12:00:00Z"), data: {} },
        ),
      ),
    );
  // What PATCH /api/crew-invoices/[id] does when a paid bill goes back to RETURNED.
  const returnBill = () =>
    as(() =>
      prisma.$transaction(async (tx) => {
        await tx.crewInvoice.update({ where: { id: f.bill.id }, data: { status: "RETURNED", paidAt: null } });
        await voidCommitmentLedgerEntry("crew_invoice", f.bill.id, "Crew invoice returned to returned", tx);
        await syncCrewPaySupersession(f.project.id, f.gaffer.id, tx);
      }),
    );
  const row = (sourceType: "booking" | "project_crew" | "crew_invoice", sourceId: string) =>
    as(() => prisma.commitmentLedgerEntry.findFirstOrThrow({ where: { sourceType, sourceId } }));

  await t.test("booked and unpaid, the booking is owed", async () => {
    assert.deepEqual(await numbers(), expect(0, 130_000));
  });

  await t.test("the roster line marked paid settles the booking", async () => {
    await setRoster({ bookingStatus: "paid" });
    assert.deepEqual(await numbers(), expect(85_000, 60_000), "$850 spent; only Sam's $600 is still owed");
    const booked = await row("booking", f.booking.id);
    assert.ok(booked.voidedAt, "voided, not deleted");
    assert.equal(booked.voidReason, CREW_PAY_SETTLES_BOOKING_REASON);
  });

  await t.test("the crew bill paid too counts once, and the bill is the one that counts", async () => {
    await payBill();
    assert.deepEqual(await numbers(), expect(85_000, 60_000), "this read $1,700 spent and $700 owed");
    assert.equal((await row("crew_invoice", f.bill.id)).voidedAt, null);
    const roster = await row("project_crew", f.roster.id);
    assert.ok(roster.voidedAt);
    assert.equal(roster.voidReason, CREW_BILL_COUNTS_REASON);
  });

  await t.test("editing the roster rate after the bill is paid does not bring the roster row back", async () => {
    await setRoster({ dayRateCents: 90_000 });
    assert.deepEqual(await numbers(), expect(85_000, 60_000));
    assert.equal((await row("project_crew", f.roster.id)).amountCents, 105_000, "the voided row still tracks the rate");
  });

  await t.test("editing the booking after she is paid does not bring the commitment back", async () => {
    const edited = await as(() => prisma.booking.update({ where: { id: f.booking.id }, data: { rateCents: 75_000 } }));
    await as(() => recordBookingCommitment(edited, "Booking Rosa Delgado"));
    assert.deepEqual(await numbers(), expect(85_000, 60_000));
  });

  await t.test("returning the bill hands the pay back to the roster line", async () => {
    await returnBill();
    assert.deepEqual(await numbers(), expect(105_000, 60_000), "the roster's $900 + $150 kit is the paid figure again");
  });

  await t.test("un-marking the roster line puts the booking back to owed", async () => {
    await setRoster({ bookingStatus: "booked" });
    assert.deepEqual(await numbers(), expect(0, 135_000), "Rosa's edited $750 booking and Sam's $600 are owed");
  });

  await t.test("a booking cancelled while settled stays out when the pay is undone", async () => {
    await setRoster({ bookingStatus: "paid" });
    await as(async () => {
      await prisma.booking.update({ where: { id: f.booking.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      await voidCommitmentLedgerEntry("booking", f.booking.id, "Booking cancelled");
    });
    await setRoster({ bookingStatus: "booked" });
    assert.deepEqual(await numbers(), expect(0, 60_000));
  });

  await t.test("her booking on another project is untouched", async () => {
    assert.deepEqual(await numbers(f.other.id), expect(0, 70_000));
    assert.equal((await row("booking", f.elsewhere.id)).voidedAt, null);
  });
});
