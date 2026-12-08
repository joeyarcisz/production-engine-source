/**
 * VendorInvoice (Vendor -> PurchaseOrder -> Commitment) mirrors as a
 * QuickBooks Bill the same way CrewInvoice does: this is that pair, one hop
 * out. A submitted vendor invoice pushes as a Bill, a Bill settled in
 * QuickBooks advances the VendorPaymentStatus to paid with a ledger row and
 * an actualization entry, and the Bill can be deleted from either side.
 *
 * QuickBooks itself is a fake fetch keyed by path, same shape as the crew
 * test. Everything on this side of the wire is real: the tenant-scoped
 * client, the sync flag, the ledger, the actualization entry.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

process.env.QUICKBOOKS_ENCRYPTION_KEY ??= "test-only-key-with-enough-entropy";

type FakeCall = { method: string; path: string; body: unknown };

/** A QuickBooks Online that answers the calls the vendor-bill sync makes. */
function fakeQuickBooks() {
  const calls: FakeCall[] = [];
  const state = { billBalance: 125000, billDeletedInQb: false, vendorNameTaken: false };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    const route = url.pathname.replace(/^\/v3\/company\/[^/]+/, "");
    calls.push({ method, path: route + url.search, body });
    const query = url.searchParams.get("query") ?? "";
    if (route === "/query" && /FROM Account/.test(query)) {
      if (/'Expense'/.test(query)) {
        return json(200, { QueryResponse: { Account: [{ Id: "7", Name: "Office Supplies" }, { Id: "9", Name: "Contract Labor" }] } });
      }
      return json(200, { QueryResponse: {} });
    }
    if (route === "/query" && /FROM Vendor/.test(query)) return json(200, { QueryResponse: {} });
    if (route === "/vendor" && method === "POST") {
      if (state.vendorNameTaken && !/\(/.test(String(body?.DisplayName))) {
        return json(400, { Fault: { Error: [{ code: "6240", Detail: "Duplicate Name Exists Error" }] } });
      }
      return json(200, { Vendor: { Id: "V1", DisplayName: body?.DisplayName } });
    }
    if (route === "/bill" && method === "POST" && !url.searchParams.has("operation")) {
      return json(200, { Bill: { Id: "B1", DocNumber: body?.DocNumber } });
    }
    if (route === "/bill/B1" && method === "GET") {
      if (state.billDeletedInQb) return json(400, { Fault: { Error: [{ code: "610", Detail: "Object Not Found" }] } });
      return json(200, { Bill: { Id: "B1", SyncToken: "3", Balance: state.billBalance, MetaData: { LastUpdatedTime: "2026-09-05T15:00:00Z" }, LinkedTxn: state.billBalance === 0 ? [{ TxnId: "P1", TxnType: "BillPaymentCheck" }] : [] } });
    }
    if (route === "/bill" && url.searchParams.get("operation") === "delete") return json(200, { Bill: { Id: "B1", status: "Deleted" } });
    return json(404, { Fault: { Error: [{ code: "404", Detail: `unhandled ${method} ${route}` }] } });
  };
  return { calls, state, fetchImpl };
}

test("a vendor invoice becomes a QuickBooks bill, paid status flows back with a ledger row and an actualization entry, the bill can be deleted, and vendor name collisions resolve", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the vendor-bill sync proof could not start a database; do not skip it in CI.");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const qb = fakeQuickBooks();
  const realFetch = globalThis.fetch;
  globalThis.fetch = qb.fetchImpl;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { encryptQuickBooksSecret } = await import("../../lib/quickbooks");
    const sync = await import("../../lib/quickbooks-sync");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "vendor-bills", name: "Vendor Bills", status: "ACTIVE" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    await prismaUnsafe.quickBooksConnection.create({
      data: {
        tenantId: tenant.id,
        realmId: "realm-1",
        connected: true,
        accessTokenEncrypted: encryptQuickBooksSecret("access"),
        accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Northstar", isDefault: true } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Launch film" } });
    const vendor = await prismaUnsafe.vendor.create({
      data: { tenantId: tenant.id, name: "Griplight Rentals", email: "ap@griplight.example", phone: "+12145550100\nMobile: +12145550100", city: "Dallas", state: "TX" },
    });
    const vendorCommitment = await prismaUnsafe.vendorCommitment.create({
      data: { tenantId: tenant.id, projectId: project.id, vendorId: vendor.id, description: "Grip package", status: "active" },
    });
    const po = await prismaUnsafe.purchaseOrder.create({
      data: { tenantId: tenant.id, commitmentId: vendorCommitment.id, projectId: project.id, number: "PO-1001", amountCents: 200000 },
    });
    const budget = await prismaUnsafe.projectBudget.create({ data: { tenantId: tenant.id, projectId: project.id } });
    const budgetLine = await prismaUnsafe.budgetLineItem.create({
      data: { tenantId: tenant.id, budgetId: budget.id, category: "Grip & Electric", description: "Grip package" },
    });
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: {
        tenantId: tenant.id,
        purchaseOrderId: po.id,
        vendorId: vendor.id,
        invoiceNumber: "INV-500",
        invoiceDate: new Date("2026-09-04T12:00:00Z"),
        dueDate: new Date("2026-09-18T00:00:00Z"),
        amountCents: 125000,
        budgetLineItemId: budgetLine.id,
      },
    });
    await prismaUnsafe.vendorPaymentStatus.create({
      data: { tenantId: tenant.id, vendorInvoiceId: invoice.id, state: "pending" },
    });

    // Write side: vendor created (phone cleaned to one line), then the bill.
    const first = await asTenant(() => sync.syncVendorInvoiceToQB(invoice.id));
    assert.deepEqual(first, { success: true, qbBillId: "B1", qbVendorId: "V1" });
    const vendorPost = qb.calls.find((c) => c.method === "POST" && c.path === "/vendor");
    assert.ok(vendorPost, "a QB vendor was created for the vendor");
    assert.deepEqual((vendorPost.body as Record<string, unknown>).PrimaryPhone, { FreeFormNumber: "+12145550100" });
    assert.equal((vendorPost.body as Record<string, unknown>).DisplayName, "Griplight Rentals");
    const billPost = qb.calls.find((c) => c.method === "POST" && c.path === "/bill");
    assert.ok(billPost, "a bill was created");
    const bill = billPost.body as { DocNumber: string; VendorRef: { value: string }; TxnDate: string; DueDate: string; PrivateNote: string; Line: Array<{ Amount: number; Description: string; AccountBasedExpenseLineDetail: { AccountRef: { value: string } } }> };
    assert.equal(bill.DocNumber, "INV-500", "the bill carries the vendor's own invoice number");
    assert.equal(bill.VendorRef.value, "V1");
    assert.equal(bill.TxnDate, "2026-09-04");
    assert.equal(bill.DueDate, "2026-09-18");
    assert.equal(bill.Line.length, 1);
    assert.equal(bill.Line[0].Amount, 1250, "integer cents cross to dollars once");
    assert.equal(bill.Line[0].Description, "Grip & Electric", "a coded invoice's line description is the budget line's category");
    assert.equal(bill.Line[0].AccountBasedExpenseLineDetail.AccountRef.value, "9", "the labor-named expense account wins over the first one listed");
    assert.match(bill.PrivateNote, /PO PO-1001/);
    const linked = await prismaUnsafe.vendorInvoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { vendor: true } });
    assert.equal(linked.qbBillId, "B1");
    assert.equal(linked.qbBillSyncStatus, "synced");
    assert.equal(linked.vendor.qbVendorId, "V1");

    // Idempotent: a second sync links the same bill without a second POST.
    const billPosts = () => qb.calls.filter((c) => c.method === "POST" && c.path === "/bill").length;
    const before = billPosts();
    const again = await asTenant(() => sync.syncVendorInvoiceToQB(invoice.id));
    assert.equal(again.qbBillId, "B1");
    assert.equal(billPosts(), before, "an already-mirrored invoice is not re-posted");

    // Read side: an open bill changes nothing.
    const open = await asTenant(() => sync.refreshAllVendorBillPaymentStatuses());
    assert.deepEqual(open, { checked: 1, updated: 0, errors: 0, hasMore: false });
    const stillPending = await prismaUnsafe.vendorPaymentStatus.findFirstOrThrow({ where: { vendorInvoiceId: invoice.id } });
    assert.equal(stillPending.state, "pending");

    // The producer pays the bill in QuickBooks.
    qb.state.billBalance = 0;
    const paid = await asTenant(() => sync.refreshAllVendorBillPaymentStatuses());
    assert.deepEqual(paid, { checked: 1, updated: 1, errors: 0, hasMore: false });
    const settled = await prismaUnsafe.vendorPaymentStatus.findFirstOrThrow({ where: { vendorInvoiceId: invoice.id } });
    assert.equal(settled.state, "paid");
    assert.equal(settled.paidAt?.toISOString(), "2026-09-05T15:00:00.000Z");
    const ledger = await prismaUnsafe.commitmentLedgerEntry.findMany({ where: { tenantId: tenant.id, sourceType: "vendor_invoice", sourceId: invoice.id, voidedAt: null } });
    assert.equal(ledger.length, 1, "one active ledger row, like the manual mark-paid path");
    assert.equal(ledger[0].lifecycleStage, "paid");
    assert.equal(ledger[0].amountCents, 125000);
    assert.equal(ledger[0].projectId, project.id);

    // A paid, coded invoice lands in actuals.
    const actualization = await prismaUnsafe.actualizationEntry.findFirstOrThrow({ where: { tenantId: tenant.id, vendorInvoiceId: invoice.id } });
    assert.equal(actualization.actualCents, 125000);
    assert.equal(actualization.budgetLineItemId, budgetLine.id);
    assert.equal(actualization.department, "Grip & Electric");

    // The paid rate is recorded for pricing memory.
    const rate = await prismaUnsafe.preferredRateHistory.findFirstOrThrow({ where: { tenantId: tenant.id, sourceInvoiceId: invoice.id } });
    assert.equal(rate.rateCents, 125000);
    assert.equal(rate.vendorId, vendor.id);

    // Settled invoices leave the polling set.
    const after = await asTenant(() => sync.refreshAllVendorBillPaymentStatuses());
    assert.deepEqual(after, { checked: 0, updated: 0, errors: 0, hasMore: false });

    // Deleting the bill reads the SyncToken first, then deletes.
    const voided = await asTenant(() => sync.voidVendorBillInQB("B1", invoice.id));
    assert.deepEqual(voided, { success: true });
    const del = qb.calls.find((c) => c.path.startsWith("/bill?operation=delete"));
    assert.deepEqual(del?.body, { Id: "B1", SyncToken: "3" });

    // A bill deleted inside QuickBooks is flagged once and then left alone.
    const secondPo = await prismaUnsafe.purchaseOrder.create({
      data: { tenantId: tenant.id, commitmentId: vendorCommitment.id, projectId: project.id, number: "PO-1002", amountCents: 50000 },
    });
    const second = await prismaUnsafe.vendorInvoice.create({
      data: { tenantId: tenant.id, purchaseOrderId: secondPo.id, vendorId: vendor.id, invoiceNumber: "INV-501", invoiceDate: new Date(), amountCents: 50000, qbBillId: "B1" },
    });
    await prismaUnsafe.vendorPaymentStatus.create({ data: { tenantId: tenant.id, vendorInvoiceId: second.id, state: "pending" } });
    qb.state.billDeletedInQb = true;
    const gone = await asTenant(() => sync.refreshAllVendorBillPaymentStatuses());
    assert.deepEqual(gone, { checked: 1, updated: 1, errors: 0, hasMore: false });
    const flagged = await prismaUnsafe.vendorInvoice.findUniqueOrThrow({ where: { id: second.id } });
    assert.equal(flagged.qbBillSyncStatus, "deleted_in_qb");
    assert.equal(flagged.qbBillId, "B1", "the link is kept for the audit trail");
    const secondStatus = await prismaUnsafe.vendorPaymentStatus.findFirstOrThrow({ where: { vendorInvoiceId: second.id } });
    assert.equal(secondStatus.state, "pending", "a deleted bill is not a paid bill");
    assert.deepEqual(await asTenant(() => sync.refreshAllVendorBillPaymentStatuses()), { checked: 0, updated: 0, errors: 0, hasMore: false });

    // A second workspace whose QuickBooks already holds the name: the retry
    // carries a disambiguated DisplayName rather than failing or duplicating.
    const collision = fakeQuickBooks();
    collision.state.vendorNameTaken = true;
    globalThis.fetch = collision.fetchImpl;
    const other = await prismaUnsafe.tenant.create({ data: { slug: "vendor-vendors", name: "Vendor Vendors", status: "ACTIVE" } });
    await prismaUnsafe.quickBooksConnection.create({
      data: { tenantId: other.id, realmId: "realm-2", connected: true, accessTokenEncrypted: encryptQuickBooksSecret("access"), accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000) },
    });
    const otherVendor = await prismaUnsafe.vendor.create({ data: { tenantId: other.id, name: "Griplight Rentals", email: "billing@griplight.example" } });
    const createResult = await withTenant({ tenantId: other.id }, () => sync.syncVendorToQB(otherVendor.id));
    assert.equal(createResult.success, true);
    const names = collision.calls.filter((c) => c.method === "POST" && c.path === "/vendor").map((c) => (c.body as { DisplayName: string }).DisplayName);
    assert.deepEqual(names, ["Griplight Rentals", "Griplight Rentals (billing@griplight.example)"], "the retry carries a disambiguated name");
    assert.equal((await prismaUnsafe.vendor.findUniqueOrThrow({ where: { id: otherVendor.id } })).qbVendorId, "V1");
    assert.equal((await prismaUnsafe.vendor.findUniqueOrThrow({ where: { id: vendor.id } })).qbVendorId, "V1", "the first workspace's link is untouched");
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
