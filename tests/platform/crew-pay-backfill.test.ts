/**
 * scripts/backfill-crew-pay-supersession.ts applies the already-merged rule
 * in lib/crew-pay-supersession.ts to ledger rows written before the rule
 * existed. This builds the PRE-FIX state directly with
 * prisma.commitmentLedgerEntry.create (as main wrote rows before the rule
 * shipped) and checks the backfill's dry run and apply.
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

test("the script never touches .env.local / .env.development.local and never prints the full connection string", () => {
  const source = readFileSync("scripts/backfill-crew-pay-supersession.ts", "utf8");
  assert.doesNotMatch(source, /\.env\.local/);
  assert.doesNotMatch(source, /\.env\.development\.local/);
  assert.doesNotMatch(source, /console\.log\([^)]*POSTGRES_PRISMA_URL\)/);
  assert.doesNotMatch(source, /process\.env\.POSTGRES_PRISMA_URL\)/, "must not log the raw env value directly");
});

test("backfill voids the pre-fix double-counted rows and is idempotent", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { computeEFC } = await import("../../lib/efc");
  const { CREW_PAY_SETTLES_BOOKING_REASON, CREW_BILL_COUNTS_REASON } = await import(
    "../../lib/crew-pay-supersession"
  );
  const { backfillCrewPaySupersession } = await import(
    "../../scripts/backfill-crew-pay-supersession"
  );

  const tenantA = await prisma.tenant.create({ data: { slug: "backfill-a", name: "Backfill A" } });
  const tenantB = await prisma.tenant.create({ data: { slug: "backfill-b", name: "Backfill B" } });
  const asA = <T,>(fn: () => T | Promise<T>) =>
    withTenant({ tenantId: tenantA.id, writable: true, userId: "user_1" }, fn);
  const asB = <T,>(fn: () => T | Promise<T>) =>
    withTenant({ tenantId: tenantB.id, writable: true, userId: "user_1" }, fn);

  const fA = await asA(async () => {
    const client = await prisma.client.create({ data: { tenantId: tenantA.id, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId: tenantA.id, clientId: client.id, name: "Spot" } });
    await prisma.projectBudget.create({ data: { tenantId: tenantA.id, projectId: project.id } });

    const gaffer = await prisma.crewMember.create({ data: { tenantId: tenantA.id, name: "Rosa Delgado", role: "Gaffer" } });
    const grip = await prisma.crewMember.create({ data: { tenantId: tenantA.id, name: "Sam Ortiz", role: "Key Grip" } });

    const roster = await prisma.projectCrew.create({
      data: {
        tenantId: tenantA.id,
        projectId: project.id,
        crewMemberId: gaffer.id,
        name: "Rosa Delgado",
        role: "Gaffer",
        dayRateCents: 70_000,
        kitFeeCents: 15_000,
        bookingStatus: "paid",
      },
    });
    const booking = await prisma.booking.create({
      data: { tenantId: tenantA.id, projectId: project.id, resourceType: "PERSON", crewMemberId: gaffer.id, rateCents: 70_000 },
    });
    const gripBooking = await prisma.booking.create({
      data: { tenantId: tenantA.id, projectId: project.id, resourceType: "PERSON", crewMemberId: grip.id, rateCents: 60_000 },
    });

    const template = await prisma.documentTemplate.create({
      data: { tenantId: tenantA.id, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
    });
    const document = await prisma.document.create({
      data: { tenantId: tenantA.id, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { totalPayment: 850 } },
    });
    const bill = await prisma.crewInvoice.create({
      data: { tenantId: tenantA.id, documentId: document.id, crewMemberId: gaffer.id, status: "PAID", paidAt: new Date("2026-01-01T00:00:00Z") },
    });

    // PRE-FIX ledger rows: written directly, as main did before the rule
    // existed, so no supersession has ever been applied.
    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantA.id, projectId: project.id, sourceType: "booking", sourceId: booking.id,
        bookingId: booking.id, lifecycleStage: "committed", label: "Booking Rosa Delgado", amountCents: 70_000,
      },
    });
    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantA.id, projectId: project.id, sourceType: "booking", sourceId: gripBooking.id,
        bookingId: gripBooking.id, lifecycleStage: "committed", label: "Booking Sam Ortiz", amountCents: 60_000,
      },
    });
    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantA.id, projectId: project.id, sourceType: "project_crew", sourceId: roster.id,
        projectCrewId: roster.id, lifecycleStage: "paid", label: "Roster paid Rosa Delgado", amountCents: 85_000,
      },
    });
    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantA.id, projectId: project.id, sourceType: "crew_invoice", sourceId: bill.id,
        crewInvoiceId: bill.id, lifecycleStage: "paid", label: "Crew bill paid Rosa Delgado", amountCents: 85_000,
      },
    });

    return { project, gaffer, grip, roster, booking, gripBooking, bill };
  });

  const fB = await asB(async () => {
    const client = await prisma.client.create({ data: { tenantId: tenantB.id, name: "Bravo" } });
    const project = await prisma.project.create({ data: { tenantId: tenantB.id, clientId: client.id, name: "Job" } });
    await prisma.projectBudget.create({ data: { tenantId: tenantB.id, projectId: project.id } });
    const member = await prisma.crewMember.create({ data: { tenantId: tenantB.id, name: "Ali Reyes", role: "Sound" } });
    const roster = await prisma.projectCrew.create({
      data: {
        tenantId: tenantB.id, projectId: project.id, crewMemberId: member.id, name: "Ali Reyes", role: "Sound",
        dayRateCents: 50_000, bookingStatus: "paid",
      },
    });
    const booking = await prisma.booking.create({
      data: { tenantId: tenantB.id, projectId: project.id, resourceType: "PERSON", crewMemberId: member.id, rateCents: 40_000 },
    });

    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantB.id, projectId: project.id, sourceType: "booking", sourceId: booking.id,
        bookingId: booking.id, lifecycleStage: "committed", label: "Booking Ali Reyes", amountCents: 40_000,
      },
    });
    await prisma.commitmentLedgerEntry.create({
      data: {
        tenantId: tenantB.id, projectId: project.id, sourceType: "project_crew", sourceId: roster.id,
        projectCrewId: roster.id, lifecycleStage: "paid", label: "Roster paid Ali Reyes", amountCents: 50_000,
      },
    });

    return { project, member, roster, booking };
  });

  const rows = async (tenantId: string) =>
    withTenant({ tenantId, writable: true }, () => prisma.commitmentLedgerEntry.findMany());

  await t.test("dry run reports both pairs and writes nothing", async () => {
    const report = await backfillCrewPaySupersession({ apply: false });
    assert.equal(report.applied, false);
    assert.equal(report.pairsChanged, 2);
    assert.equal(report.rowsVoided, 3);
    assert.equal(report.committedCentsRemoved, 110_000);
    assert.equal(report.paidCentsRemoved, 85_000);

    for (const row of await rows(tenantA.id)) assert.equal(row.voidedAt, null, `${row.sourceType} ${row.sourceId} was written by a dry run`);
    for (const row of await rows(tenantB.id)) assert.equal(row.voidedAt, null, `${row.sourceType} ${row.sourceId} was written by a dry run`);
  });

  await t.test("tenant filter narrows the dry run to one workspace", async () => {
    const report = await backfillCrewPaySupersession({ apply: false, tenantId: tenantB.id });
    assert.equal(report.pairsChecked, 1);
    assert.equal(report.pairsChanged, 1);
    assert.equal(report.rowsVoided, 1);
    assert.equal(report.committedCentsRemoved, 40_000);
    assert.equal(report.paidCentsRemoved, 0);
    assert.equal(report.changes[0]?.tenantId, tenantB.id);
  });

  await t.test("apply voids the same rows and fixes EFC for both tenants", async () => {
    const report = await backfillCrewPaySupersession({ apply: true });
    assert.equal(report.applied, true);
    assert.equal(report.pairsChanged, 2);
    assert.equal(report.rowsVoided, 3);
    assert.equal(report.committedCentsRemoved, 110_000);
    assert.equal(report.paidCentsRemoved, 85_000);

    const efcA = await withTenant({ tenantId: tenantA.id, writable: true }, () => computeEFC(fA.project.id));
    assert.deepEqual([Math.round(efcA.actual * 100), Math.round(efcA.committed * 100)], [85_000, 60_000]);
    const efcB = await withTenant({ tenantId: tenantB.id, writable: true }, () => computeEFC(fB.project.id));
    assert.deepEqual([Math.round(efcB.actual * 100), Math.round(efcB.committed * 100)], [50_000, 0]);

    const rosterRow = await withTenant({ tenantId: tenantA.id, writable: true }, () =>
      prisma.commitmentLedgerEntry.findFirstOrThrow({ where: { sourceType: "project_crew", sourceId: fA.roster.id } }),
    );
    assert.ok(rosterRow.voidedAt);
    assert.equal(rosterRow.voidReason, CREW_BILL_COUNTS_REASON);

    const bookingRow = await withTenant({ tenantId: tenantA.id, writable: true }, () =>
      prisma.commitmentLedgerEntry.findFirstOrThrow({ where: { sourceType: "booking", sourceId: fA.booking.id } }),
    );
    assert.ok(bookingRow.voidedAt);
    assert.equal(bookingRow.voidReason, CREW_PAY_SETTLES_BOOKING_REASON);

    const bBookingRow = await withTenant({ tenantId: tenantB.id, writable: true }, () =>
      prisma.commitmentLedgerEntry.findFirstOrThrow({ where: { sourceType: "booking", sourceId: fB.booking.id } }),
    );
    assert.ok(bBookingRow.voidedAt);
    assert.equal(bBookingRow.voidReason, CREW_PAY_SETTLES_BOOKING_REASON);
  });

  await t.test("a second apply is a no-op", async () => {
    const report = await backfillCrewPaySupersession({ apply: true });
    assert.equal(report.pairsChanged, 0);
    assert.equal(report.rowsVoided, 0);
    assert.equal(report.committedCentsRemoved, 0);
    assert.equal(report.paidCentsRemoved, 0);
  });
});
