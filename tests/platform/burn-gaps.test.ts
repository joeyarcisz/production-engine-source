/**
 * Two ways the burn report and EFC still disagreed with the money
 * (lib/burn-rate.ts, lib/plaid.ts matchTenantWithdrawals).
 *
 * The burn report's department rows only listed the nine budget categories,
 * so a paid crew bill (filed as "crew") and a card charge coded to the job
 * but to no line were in the total and in no row. And a card charge coded to
 * a job before its vendor invoice matched counted twice once the match marked
 * that invoice paid: once as the coded charge, once as the invoice.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { burnCategory } from "../../lib/burn-rate";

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

test("a department burns against its budget category, crew is Shooting Crew, anything else is the catch-all", () => {
  assert.equal(burnCategory("E"), "E");
  assert.equal(burnCategory("crew"), "B");
  assert.equal(burnCategory("Crew"), "B");
  assert.equal(burnCategory("Bank spend"), "other");
  assert.equal(burnCategory("extra_gear"), "other");
  assert.equal(burnCategory(null), "other");
});

test("the burn report's department rows add up to its totals, and a coded charge that paid a vendor invoice counts once", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { computeEFC } = await import("../../lib/efc");
  const { computeBurnReport } = await import("../../lib/burn-rate");
  const { matchTenantWithdrawals } = await import("../../lib/plaid");
  const finance = await import("../../lib/plaid-finance-db");

  const tenant = await prisma.tenant.create({ data: { slug: "burn-gaps", name: "Burn Gaps" } });
  const tenantId = tenant.id;
  const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
  const daysAgo = (n: number) => {
    const d = new Date(Date.now() - n * 86_400_000);
    return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
  };

  const f = await as(async () => {
    const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
    const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
    const props = await prisma.budgetLineItem.create({
      data: { tenantId, budgetId: budget.id, category: "E", description: "Props", sortOrder: 1 },
    });
    const grip = await prisma.budgetLineItem.create({
      data: { tenantId, budgetId: budget.id, category: "G", description: "Grip package", sortOrder: 2 },
    });
    // A paid crew bill, filed the way lib/crew-invoice-mark-paid.ts files it.
    await prisma.commitmentLedgerEntry.create({
      data: { tenantId, projectId: project.id, sourceType: "crew_invoice", sourceId: "ci_1", lifecycleStage: "paid", department: "crew", label: "Paid crew invoice: Gaffer", amountCents: 50_000 },
    });

    const vendor = await prisma.vendor.create({ data: { tenantId, name: "Grip House", category: "Grip" } });
    const commitment = await prisma.vendorCommitment.create({
      data: { tenantId, projectId: project.id, vendorId: vendor.id, description: "Grip", status: "active" },
    });
    const purchaseOrder = await prisma.purchaseOrder.create({
      data: { tenantId, projectId: project.id, commitmentId: commitment.id, number: "PO-1", amountCents: 500_000 },
    });
    const invoice = async (invoiceNumber: string, amountCents: number) => {
      const row = await prisma.vendorInvoice.create({
        data: { tenantId, purchaseOrderId: purchaseOrder.id, vendorId: vendor.id, invoiceNumber, invoiceDate: daysAgo(12), dueDate: daysAgo(-10), amountCents, budgetLineItemId: grip.id },
      });
      await prisma.vendorPaymentStatus.create({ data: { tenantId, vendorInvoiceId: row.id, state: "pending" } });
      return row;
    };
    const gripInvoice = await invoice("INV-1", 150_000);
    const otherInvoice = await invoice("INV-2", 90_000);

    await prisma.plaidItem.create({
      data: { tenantId, itemId: "item_g", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
    });
    await prisma.plaidAccount.create({
      data: { tenantId, itemId: "item_g", accountId: "acc_g", name: "Card", type: "depository", availableBalance: "5000.00" },
    });
    for (const [transactionId, amount] of [["t_tape", "40.00"], ["t_prop", "20.00"], ["t_wire", "1500.00"], ["t_lunch", "900.00"]] as const) {
      await prisma.plaidTransaction.create({
        data: { tenantId, accountId: "acc_g", transactionId, date: daysAgo(5), name: transactionId, amount, pending: false },
      });
    }
    return { project, props, grip, gripInvoice, otherInvoice };
  });

  // The producer codes the tape to the job but no line, the prop to its
  // line, and the $1,500 wire to the job before its invoice has matched.
  // The $900 lunch they mark personal.
  await as(() => finance.codeSpend({ transactionIds: ["t_tape", "t_wire"], projectId: f.project.id, userId: "user_1" }));
  await as(() => finance.codeSpend({ transactionIds: ["t_prop"], projectId: f.project.id, budgetLineItemId: f.props.id, userId: "user_1" }));
  await as(() => finance.setSpendDisposition({ transactionIds: ["t_lunch"], disposition: "personal", userId: "user_1" }));

  await t.test("every dollar spent lands in one department row", async () => {
    const burn = await as(() => computeBurnReport(f.project.id));
    const row = (code: string) => burn.byDepartment.find((d) => d.code === code)?.actual ?? 0;
    assert.equal(Math.round(row("B") * 100), 50_000, "the paid crew bill is Shooting Crew");
    assert.equal(Math.round(row("E") * 100), 2_000, "the prop, on its line's category");
    assert.equal(Math.round(row("other") * 100), 4_000 + 150_000, "coded to the job, on no line");
    const rows = burn.byDepartment.reduce((sum, d) => sum + d.actual, 0);
    assert.equal(Math.round(rows * 100), Math.round(burn.spendToDate * 100));
  });

  await t.test("when the wire matches its vendor invoice, the invoice takes the coded charge's place", async () => {
    await as(() => matchTenantWithdrawals(tenantId));
    const status = await as(() => prisma.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: f.gripInvoice.id } }));
    assert.equal(status?.state, "paid");
    const review = await as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId: "t_wire" } }));
    assert.equal(review?.actualizationEntryId, null, "the coded actual is gone");
    assert.equal(review?.disposition, null);

    const spent = 50_000 + 4_000 + 2_000 + 150_000;
    const efc = await as(() => computeEFC(f.project.id));
    assert.equal(Math.round(efc.actual * 100), spent, "the $1,500 counts once, as the invoice");
    const burn = await as(() => computeBurnReport(f.project.id));
    assert.equal(Math.round(burn.spendToDate * 100), spent);
    const row = (code: string) => burn.byDepartment.find((d) => d.code === code)?.actual ?? 0;
    assert.equal(Math.round(row("other") * 100), 4_000, "only the tape is left on no line");
  });

  await t.test("a withdrawal marked personal is never taken as a vendor payment", async () => {
    const lunch = await as(() => prisma.plaidTransaction.findFirst({ where: { transactionId: "t_lunch" } }));
    assert.equal(lunch?.matchedVendorInvoiceId, null);
    const status = await as(() => prisma.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: f.otherInvoice.id } }));
    assert.equal(status?.state, "pending");
  });

  await t.test("a charge that paid a vendor invoice cannot be coded again", async () => {
    await assert.rejects(
      as(() => finance.codeSpend({ transactionIds: ["t_wire"], projectId: f.project.id, userId: "user_1" })),
      /already paid a vendor invoice/,
    );
  });
});

test("overtime named on a crew bill stops counting as owed once that bill is paid", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { computeEFC } = await import("../../lib/efc");
  const { computeBurnReport } = await import("../../lib/burn-rate");
  const { transitionCrewInvoiceToPaid } = await import("../../lib/crew-invoice-mark-paid");

  const tenant = await prisma.tenant.create({ data: { slug: "burn-crew-ot", name: "Burn Crew OT" } });
  const tenantId = tenant.id;
  const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);

  const f = await as(async () => {
    const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
    await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
    const dpr = await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: new Date("2026-09-10T00:00:00Z") } });
    const overtime = await prisma.hotCostEntry.create({
      data: { tenantId, projectId: project.id, dprId: dpr.id, category: "overtime", label: "Gaffer overtime", amountCents: 18_000, approved: true },
    });
    await prisma.commitmentLedgerEntry.create({
      data: { tenantId, projectId: project.id, sourceType: "hot_cost", sourceId: overtime.id, hotCostEntryId: overtime.id, lifecycleStage: "committed", label: "Gaffer overtime", amountCents: 18_000 },
    });
    const crew = await prisma.crewMember.create({ data: { tenantId, name: "Jordan Lee", role: "Gaffer" } });
    const template = await prisma.documentTemplate.create({
      data: { tenantId, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
    });
    const document = await prisma.document.create({
      data: { tenantId, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { totalPayment: 630 } },
    });
    const bill = await prisma.crewInvoice.create({ data: { tenantId, documentId: document.id, crewMemberId: crew.id, status: "RETURNED" } });
    return { project, overtime, crew, document, bill };
  });
  const numbers = async () => {
    const efc = await as(() => computeEFC(f.project.id));
    const burn = await as(() => computeBurnReport(f.project.id));
    return {
      efc: [Math.round(efc.actual * 100), Math.round(efc.committed * 100)],
      burn: [Math.round(burn.spendToDate * 100), Math.round(burn.committedToDate * 100)],
    };
  };

  // The bill names the overtime but is not paid: it is still owed.
  await as(() => prisma.hotCostEntry.update({ where: { id: f.overtime.id }, data: { paidOnCrewInvoiceId: f.bill.id } }));
  assert.deepEqual(await numbers(), { efc: [0, 18_000], burn: [0, 18_000] });

  // Paid at $630 with the overtime in it: spent once, owed nothing.
  await as(() =>
    prisma.$transaction((tx) =>
      transitionCrewInvoiceToPaid(
        tx,
        { id: f.bill.id, crewMemberId: f.crew.id, documentId: f.document.id, document: { projectId: f.project.id }, crewMember: { name: "Jordan Lee" } },
        { amountCents: 63_000, paidAt: new Date("2026-09-20T12:00:00Z"), data: {} },
      ),
    ),
  );
  assert.deepEqual(await numbers(), { efc: [63_000, 0], burn: [63_000, 0] });

  // Not named on the bill, it is still owed: the producer has not said the bill covers it.
  await as(() => prisma.hotCostEntry.update({ where: { id: f.overtime.id }, data: { paidOnCrewInvoiceId: null } }));
  assert.deepEqual(await numbers(), { efc: [63_000, 18_000], burn: [63_000, 18_000] });
});
