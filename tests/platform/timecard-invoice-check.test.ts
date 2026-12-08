/**
 * Crew invoices checked against approved timecards
 * (lib/timecard-invoice-check.ts): display only, reimbursements left out,
 * unapproved days never counted, and no reach into another workspace.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { compareInvoiceToTimecards } from "../../lib/timecard-invoice-check";
import { startDatabase } from "./helpers/ephemeral-db";

const approved = new Date("2026-10-02T00:00:00Z");

test("an invoice within a dollar of the approved days matches", () => {
  const r = compareInvoiceToTimecards({
    formData: { totalPayment: 1305.5 },
    timecards: [{ totalCents: 130500, approvedAt: approved }],
  });
  assert.equal(r.verdict, "match");
  assert.equal(r.differenceCents, 50);
});

test("over and under are measured against approved days only", () => {
  const cards = [
    { totalCents: 100000, approvedAt: approved },
    { totalCents: 90000, approvedAt: null },
  ];
  const over = compareInvoiceToTimecards({ formData: { totalPayment: 1900 }, timecards: cards });
  assert.equal(over.verdict, "over");
  assert.equal(over.differenceCents, 90000);
  assert.equal(over.approvedDays, 1);
  assert.equal(over.pendingDays, 1);
  const under = compareInvoiceToTimecards({ formData: { totalPayment: 500 }, timecards: cards });
  assert.equal(under.verdict, "under");
  assert.equal(under.differenceCents, -50000);
});

test("reimbursements on the invoice are left out, since timecards never carry them", () => {
  const r = compareInvoiceToTimecards({
    formData: { totalPayment: 1100, reimbursements: "$100.00" },
    timecards: [{ totalCents: 100000, approvedAt: approved }],
  });
  assert.equal(r.invoiceCents, 100000);
  assert.equal(r.verdict, "match");
});

test("no approved days and unreadable amounts are said plainly, not flagged", () => {
  const none = compareInvoiceToTimecards({ formData: { totalPayment: 500 }, timecards: [{ totalCents: 50000, approvedAt: null }] });
  assert.equal(none.verdict, "no_approved_timecards");
  assert.equal(none.differenceCents, null);
  const unreadable = compareInvoiceToTimecards({ formData: { notes: "see attached" }, timecards: [{ totalCents: 50000, approvedAt: approved }] });
  assert.equal(unreadable.verdict, "unreadable_invoice");
  assert.equal(unreadable.invoiceCents, null);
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

test("each job lists only its own invoices tied to crew lines with timecards", async (t) => {
  if (!db) {
    t.skip("no database available");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { listInvoiceTimecardChecks } = await import("../../lib/timecard-invoice-check");
  const as = <T,>(tenantId: string, fn: () => Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const setup = async (slug: string, invoiceDollars: number) => {
    const tenant = await prisma.tenant.create({ data: { slug, name: slug } });
    const tenantId = tenant.id;
    return as(tenantId, async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Client" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const member = await prisma.crewMember.create({ data: { tenantId, name: "Rosa Delgado", role: "Gaffer" } });
      const line = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, crewMemberId: member.id, name: "Rosa Delgado", role: "Gaffer", dayRateCents: 85000 },
      });
      const bare = await prisma.projectCrew.create({
        data: { tenantId, projectId: project.id, name: "No Cards", role: "Grip", dayRateCents: 60000 },
      });
      await prisma.timecard.create({
        data: {
          tenantId,
          projectId: project.id,
          projectCrewId: line.id,
          workDate: new Date("2026-10-01T00:00:00Z"),
          callTime: "06:30",
          wrapTime: "19:00",
          workedTenths: 125,
          straightTenths: 100,
          overtimeTenths: 25,
          doubleTimeTenths: 0,
          laborCents: 130500,
          totalCents: 130500,
          approvedAt: approved,
        },
      });
      const template = await prisma.documentTemplate.create({
        data: { tenantId, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
      });
      const invoiceFor = async (projectCrewId: string) => {
        const document = await prisma.document.create({
          data: { tenantId, templateId: template.id, projectId: project.id, projectCrewId, status: "COMPLETED", formData: { totalPayment: invoiceDollars } },
        });
        return prisma.crewInvoice.create({ data: { tenantId, documentId: document.id, crewMemberId: member.id, status: "SENT" } });
      };
      const invoice = await invoiceFor(line.id);
      await invoiceFor(bare.id);
      return { tenantId, projectId: project.id, invoiceId: invoice.id };
    });
  };

  const a = await setup("invcheck-a", 1500);
  const b = await setup("invcheck-b", 1305);

  const checksA = await as(a.tenantId, () => listInvoiceTimecardChecks(a.projectId));
  assert.equal(checksA.length, 1, "the line with no timecards is left out");
  assert.equal(checksA[0].invoiceId, a.invoiceId);
  assert.equal(checksA[0].verdict, "over");
  assert.equal(checksA[0].differenceCents, 19500);

  const crossTenant = await as(a.tenantId, () => listInvoiceTimecardChecks(b.projectId));
  assert.equal(crossTenant.length, 0, "another workspace's job returns nothing");

  const checksB = await as(b.tenantId, () => listInvoiceTimecardChecks(b.projectId));
  assert.equal(checksB[0].verdict, "match");
});
