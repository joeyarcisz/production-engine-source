/**
 * Withdrawal matching for Plaid bank feeds (lib/plaid-matching.ts,
 * lib/plaid.ts matchTenantWithdrawals). Mirrors deposit matching for money
 * out: a withdrawal that fits exactly one open vendor invoice, and no other
 * withdrawal fits that same invoice, marks the invoice paid.
 */
import assert from "node:assert/strict";
import test, { after, before } from "node:test";

import { matchWithdrawalsToVendorInvoices, withdrawalCents } from "../../lib/plaid-matching";
import { startDatabase } from "./helpers/ephemeral-db";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

// --- pure matcher ------------------------------------------------------

test("withdrawals are positive Plaid amounts, in whole cents", () => {
  assert.equal(withdrawalCents(1250.1), 125010);
  assert.equal(withdrawalCents(-40), null, "deposits are ignored");
  assert.equal(withdrawalCents(0), null);
});

test("a withdrawal matches the one open invoice with the exact amount in its window", () => {
  const invoices = [
    { id: "inv_a", amountCents: 500000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") },
    { id: "inv_b", amountCents: 120000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") },
  ];
  const matches = matchWithdrawalsToVendorInvoices(
    [
      { transactionId: "t_out", amount: 5000, date: day("2026-09-20") },
      { transactionId: "t_in", amount: -5000, date: day("2026-09-20") },
      { transactionId: "t_odd", amount: 4999.99, date: day("2026-09-20") },
    ],
    invoices,
  );
  assert.deepEqual(matches, [{ transactionId: "t_out", vendorInvoiceId: "inv_a", unique: true }]);
});

test("outside the date window, a withdrawal gets no suggestion", () => {
  const matches = matchWithdrawalsToVendorInvoices(
    [{ transactionId: "t1", amount: 100, date: day("2026-01-01") }],
    [{ id: "inv", amountCents: 10000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") }],
  );
  assert.equal(matches.length, 0);
});

test("two invoices with the same amount: a suggestion, but not unique", () => {
  const matches = matchWithdrawalsToVendorInvoices(
    [{ transactionId: "t1", amount: 100, date: day("2026-09-10") }],
    [
      { id: "inv1", amountCents: 10000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") },
      { id: "inv2", amountCents: 10000, invoiceDate: day("2026-09-02"), dueDate: day("2026-10-02") },
    ],
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].transactionId, "t1");
  assert.equal(matches[0].unique, false, "two invoices fit, so it is not guessed as certain");
});

test("two withdrawals fitting the same invoice: both get it as a suggestion, neither is unique", () => {
  const matches = matchWithdrawalsToVendorInvoices(
    [
      { transactionId: "first", amount: 100, date: day("2026-09-10") },
      { transactionId: "second", amount: 100, date: day("2026-09-12") },
    ],
    [{ id: "inv", amountCents: 10000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") }],
  );
  assert.equal(matches.length, 2);
  assert.ok(matches.every((m) => m.vendorInvoiceId === "inv"));
  assert.ok(matches.every((m) => m.unique === false), "one invoice is never unique for two withdrawals");
});

test("deposits (negative amounts) are never matched as withdrawals", () => {
  const matches = matchWithdrawalsToVendorInvoices(
    [{ transactionId: "t1", amount: -10000, date: day("2026-09-10") }],
    [{ id: "inv", amountCents: 10000, invoiceDate: day("2026-09-01"), dueDate: day("2026-10-01") }],
  );
  assert.equal(matches.length, 0);
});

// --- DB: unique match marks the invoice paid ----------------------------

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

test("a unique bank match marks the vendor invoice paid and writes the actualization entry", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  const { prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { matchTenantWithdrawals } = await import("../../lib/plaid");

  const tenant = await prismaUnsafe.tenant.create({
    data: { slug: "plaid-vendor-match", name: "Plaid Vendor Match Tenant" },
  });
  const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
  const project = await prismaUnsafe.project.create({
    data: { tenantId: tenant.id, clientId: client.id, name: "Project" },
  });
  const budget = await prismaUnsafe.projectBudget.create({ data: { tenantId: tenant.id, projectId: project.id } });
  const line = await prismaUnsafe.budgetLineItem.create({
    data: { tenantId: tenant.id, budgetId: budget.id, category: "Grip", description: "Grip package" },
  });
  const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: tenant.id, name: "Vendor", category: "Grip" } });
  const commitment = await prismaUnsafe.vendorCommitment.create({
    data: { tenantId: tenant.id, projectId: project.id, vendorId: vendor.id, description: "Commitment", status: "active" },
  });
  const purchaseOrder = await prismaUnsafe.purchaseOrder.create({
    data: { tenantId: tenant.id, projectId: project.id, commitmentId: commitment.id, number: "PO-1", amountCents: 500_000 },
  });

  const makeInvoice = async (number: string, budgetLineItemId: string | null) => {
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: {
        tenantId: tenant.id,
        purchaseOrderId: purchaseOrder.id,
        vendorId: vendor.id,
        invoiceNumber: number,
        invoiceDate: new Date("2026-09-01T00:00:00.000Z"),
        dueDate: new Date("2026-09-15T00:00:00.000Z"),
        amountCents: 150_000,
        budgetLineItemId,
      },
    });
    await prismaUnsafe.vendorPaymentStatus.create({
      data: { tenantId: tenant.id, vendorInvoiceId: invoice.id, state: "pending" },
    });
    return invoice;
  };

  const invoice = await makeInvoice("INV-BANK-1", line.id);
  const item = await prismaUnsafe.plaidItem.create({
    data: { tenantId: tenant.id, itemId: "item_1", accessTokenEncrypted: Buffer.from("test") },
  });
  const account = await prismaUnsafe.plaidAccount.create({
    data: { tenantId: tenant.id, itemId: item.itemId, accountId: "acc_1", name: "Checking" },
  });

  // 1. A unique match: one withdrawal, one open invoice at the exact amount.
  await prismaUnsafe.plaidTransaction.create({
    data: {
      tenantId: tenant.id,
      accountId: account.accountId,
      transactionId: "txn_paid",
      date: new Date("2026-09-10T00:00:00.000Z"),
      name: "Wire to Vendor",
      amount: "1500.00",
      pending: false,
    },
  });

  const matched = await withTenant({ tenantId: tenant.id, writable: true }, () =>
    matchTenantWithdrawals(tenant.id),
  );
  assert.equal(matched, 1);

  const txn = await prismaUnsafe.plaidTransaction.findFirst({ where: { transactionId: "txn_paid" } });
  assert.equal(txn?.matchedVendorInvoiceId, invoice.id);

  const status = await prismaUnsafe.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: invoice.id } });
  assert.equal(status?.state, "paid");
  assert.equal(status?.method, "bank");
  assert.equal(status?.reference, "Bank: Wire to Vendor");
  assert.equal(status?.paidAt?.toISOString().slice(0, 10), "2026-09-10");

  const entries = await prismaUnsafe.actualizationEntry.findMany({ where: { vendorInvoiceId: invoice.id } });
  assert.equal(entries.length, 1, "coded to a budget line, so the actualization entry is written");
  assert.equal(entries[0].actualCents, 150_000);

  const rate = await prismaUnsafe.preferredRateHistory.findFirst({ where: { sourceInvoiceId: invoice.id } });
  assert.ok(rate, "a paid rate is recorded from the bank match");

  // 2. A pending transaction gets a suggestion but never marks anything paid.
  const invoicePending = await makeInvoice("INV-BANK-2", line.id);
  await prismaUnsafe.plaidTransaction.create({
    data: {
      tenantId: tenant.id,
      accountId: account.accountId,
      transactionId: "txn_pending",
      date: new Date("2026-09-11T00:00:00.000Z"),
      name: "Pending wire",
      amount: "1500.00",
      pending: true,
    },
  });
  await withTenant({ tenantId: tenant.id, writable: true }, () => matchTenantWithdrawals(tenant.id));
  const pendingTxn = await prismaUnsafe.plaidTransaction.findFirst({ where: { transactionId: "txn_pending" } });
  assert.equal(pendingTxn?.matchedVendorInvoiceId, invoicePending.id, "a pending transaction still gets a suggestion");
  const pendingStatus = await prismaUnsafe.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: invoicePending.id } });
  assert.equal(pendingStatus?.state, "pending", "a pending transaction never marks the invoice paid");

  // 3. The charge posts under a new transaction id while Plaid still lists the
  // pending copy. The posted payment settles the invoice; the pending
  // suggestion does not hold it.
  await prismaUnsafe.plaidTransaction.create({
    data: {
      tenantId: tenant.id,
      accountId: account.accountId,
      transactionId: "txn_posted",
      date: new Date("2026-09-12T00:00:00.000Z"),
      name: "Posted wire",
      amount: "1500.00",
      pending: false,
    },
  });
  await withTenant({ tenantId: tenant.id, writable: true }, () => matchTenantWithdrawals(tenant.id));
  const postedStatus = await prismaUnsafe.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: invoicePending.id } });
  assert.equal(postedStatus?.state, "paid", "the posted payment marks the invoice paid despite the pending copy");
  const postedTxn = await prismaUnsafe.plaidTransaction.findFirst({ where: { transactionId: "txn_posted" } });
  assert.equal(postedTxn?.matchedVendorInvoiceId, invoicePending.id);
});
