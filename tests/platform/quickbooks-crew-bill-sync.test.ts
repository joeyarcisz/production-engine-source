/**
 * Crew and vendor payouts were bookkeeping only: a crew invoice submitted
 * through the public document link stayed SENT, nothing reached QuickBooks,
 * and the crew-payments sync route answered 501. The donor pays crew from
 * QuickBooks, so this is its crew-bill sync as a tenant-scoped twin: the
 * submitted invoice mirrors as a vendor Bill, a Bill settled in QuickBooks
 * marks the invoice paid here with a ledger row, and cancelling the document
 * deletes the Bill.
 *
 * QuickBooks itself is a fake fetch keyed by path. Everything on this side
 * of the wire is real: the tenant-scoped client, the sync flag, the ledger.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

process.env.QUICKBOOKS_ENCRYPTION_KEY ??= "test-only-key-with-enough-entropy";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("submitting a crew invoice returns it and mirrors it; cancelling the document deletes the bill", () => {
  const sign = read("app/api/doc/[token]/sign/route.ts");
  assert.match(sign, /status: "RETURNED"/, "submission is what turns SENT into RETURNED");
  assert.match(sign, /await syncCrewInvoiceToQB\(returnedInvoice\.id\)/, "the returned invoice mirrors after the commit");
  const doc = read("app/api/documents/[id]/route.ts");
  assert.match(doc, /voidCommitmentLedgerEntry\("crew_invoice", crewInvoice\.id/, "cancelling reverses the committed cost");
  assert.match(doc, /voidCrewBillInQB\(crewInvoice\.qbBillId, crewInvoice\.id\)/, "cancelling deletes the QuickBooks bill");
  const readSync = read("lib/quickbooks-read-sync.ts");
  assert.match(readSync, /refreshAllCrewBillPaymentStatuses\(\)/, "the scheduled read sync pulls crew bill paid status");
});

type FakeCall = { method: string; path: string; body: unknown };

/** A QuickBooks Online that answers the calls the crew-bill sync makes. */
function fakeQuickBooks() {
  const calls: FakeCall[] = [];
  const state = { billBalance: 450, billDeletedInQb: false, vendorNameTaken: false };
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

test("a returned crew invoice becomes a QuickBooks bill, paid status flows back with a ledger row, the bill can be deleted, and vendor name collisions resolve", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the crew-bill sync proof could not start a database; do not skip it in CI.");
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

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "crew-bills", name: "Crew Bills", status: "ACTIVE" } });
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
    const crew = await prismaUnsafe.crewMember.create({
      data: { tenantId: tenant.id, name: "Jordan Lee", role: "Gaffer", email: "jordan@example.com", phone: "+12145550100\nMobile: +12145550100", city: "Dallas", state: "TX" },
    });
    const template = await prismaUnsafe.documentTemplate.create({
      data: { tenantId: tenant.id, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Crew invoice", fieldSchema: { sections: [] } },
    });
    const document = await prismaUnsafe.document.create({
      data: { tenantId: tenant.id, templateId: template.id, projectId: project.id, status: "COMPLETED", completedAt: new Date("2026-09-04T12:00:00Z"), formData: { totalPayment: 450, role: "Gaffer" } },
    });
    const invoice = await prismaUnsafe.crewInvoice.create({
      data: { tenantId: tenant.id, documentId: document.id, crewMemberId: crew.id, status: "RETURNED", paymentMethod: "ACH", paymentDetails: { notes: "Chase checking" } },
    });

    // Write side: vendor created (phone cleaned to one line), then the bill.
    const first = await asTenant(() => sync.syncCrewInvoiceToQB(invoice.id));
    assert.deepEqual(first, { success: true, qbBillId: "B1", qbVendorId: "V1" });
    const vendorPost = qb.calls.find((c) => c.method === "POST" && c.path === "/vendor");
    assert.ok(vendorPost, "a vendor was created for the crew member");
    assert.deepEqual((vendorPost.body as Record<string, unknown>).PrimaryPhone, { FreeFormNumber: "+12145550100" });
    assert.equal((vendorPost.body as Record<string, unknown>).DisplayName, "Jordan Lee");
    const billPost = qb.calls.find((c) => c.method === "POST" && c.path === "/bill");
    assert.ok(billPost, "a bill was created");
    const bill = billPost.body as { DocNumber: string; VendorRef: { value: string }; TxnDate: string; PrivateNote: string; Line: Array<{ Amount: number; Description: string; AccountBasedExpenseLineDetail: { AccountRef: { value: string } } }> };
    assert.equal(bill.DocNumber, `CI-${invoice.id.slice(-8).toUpperCase()}`);
    assert.equal(bill.VendorRef.value, "V1");
    assert.equal(bill.TxnDate, "2026-09-04", "the bill is dated when the crew member submitted");
    assert.equal(bill.Line.length, 1);
    assert.equal(bill.Line[0].Amount, 450, "integer cents cross to dollars once");
    assert.equal(bill.Line[0].Description, "Launch film - Gaffer");
    assert.equal(bill.Line[0].AccountBasedExpenseLineDetail.AccountRef.value, "9", "the labor-named expense account wins over the first one listed");
    assert.match(bill.PrivateNote, /Payment method: Bank transfer/);
    assert.match(bill.PrivateNote, /Notes: Chase checking/);
    const linked = await prismaUnsafe.crewInvoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { crewMember: true } });
    assert.equal(linked.qbBillId, "B1");
    assert.equal(linked.qbBillSyncStatus, "synced");
    assert.equal(linked.crewMember.qbVendorId, "V1");

    // Idempotent: a second sync links the same bill without a second POST.
    const billPosts = () => qb.calls.filter((c) => c.method === "POST" && c.path === "/bill").length;
    const before = billPosts();
    const again = await asTenant(() => sync.syncCrewInvoiceToQB(invoice.id));
    assert.equal(again.qbBillId, "B1");
    assert.equal(billPosts(), before, "an already-mirrored invoice is not re-posted");

    // Read side: an open bill changes nothing.
    const open = await asTenant(() => sync.refreshAllCrewBillPaymentStatuses());
    assert.deepEqual(open, { checked: 1, updated: 0, errors: 0, hasMore: false });
    assert.equal((await prismaUnsafe.crewInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).status, "RETURNED");

    // The producer pays the bill in QuickBooks.
    qb.state.billBalance = 0;
    const paid = await asTenant(() => sync.refreshAllCrewBillPaymentStatuses());
    assert.deepEqual(paid, { checked: 1, updated: 1, errors: 0, hasMore: false });
    const settled = await prismaUnsafe.crewInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
    assert.equal(settled.status, "PAID");
    assert.equal(settled.paidAt?.toISOString(), "2026-09-05T15:00:00.000Z");
    assert.match(settled.paidNote ?? "", /paid by QuickBooks sync \(Bill #B1\)/);
    const ledger = await prismaUnsafe.commitmentLedgerEntry.findMany({ where: { tenantId: tenant.id, sourceType: "crew_invoice", sourceId: invoice.id, voidedAt: null } });
    assert.equal(ledger.length, 1, "one active ledger row, like the manual mark-paid path");
    assert.equal(ledger[0].lifecycleStage, "paid");
    assert.equal(ledger[0].amountCents, 45000);
    assert.equal(ledger[0].projectId, project.id);

    // Settled invoices leave the polling set.
    const after = await asTenant(() => sync.refreshAllCrewBillPaymentStatuses());
    assert.deepEqual(after, { checked: 0, updated: 0, errors: 0, hasMore: false });

    // Deleting the bill reads the SyncToken first, then deletes.
    const voided = await asTenant(() => sync.voidCrewBillInQB("B1", invoice.id));
    assert.deepEqual(voided, { success: true });
    const del = qb.calls.find((c) => c.path.startsWith("/bill?operation=delete"));
    assert.deepEqual(del?.body, { Id: "B1", SyncToken: "3" });

    // A bill deleted inside QuickBooks is flagged once and then left alone.
    const second = await prismaUnsafe.crewInvoice.create({
      data: { tenantId: tenant.id, documentId: (await prismaUnsafe.document.create({ data: { tenantId: tenant.id, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { totalPayment: 100 } } })).id, crewMemberId: crew.id, status: "RETURNED", qbBillId: "B1" },
    });
    qb.state.billDeletedInQb = true;
    const gone = await asTenant(() => sync.refreshAllCrewBillPaymentStatuses());
    assert.deepEqual(gone, { checked: 1, updated: 1, errors: 0, hasMore: false });
    const flagged = await prismaUnsafe.crewInvoice.findUniqueOrThrow({ where: { id: second.id } });
    assert.equal(flagged.qbBillSyncStatus, "deleted_in_qb");
    assert.equal(flagged.qbBillId, "B1", "the link is kept for the audit trail");
    assert.equal(flagged.status, "RETURNED", "a deleted bill is not a paid bill");
    assert.deepEqual(await asTenant(() => sync.refreshAllCrewBillPaymentStatuses()), { checked: 0, updated: 0, errors: 0, hasMore: false });

    // Every write was logged under this tenant.
    const logs = await prismaUnsafe.qBSyncLog.findMany({ where: { tenantId: tenant.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(
      logs.map((l) => `${l.entityType}:${l.action}:${l.syncType}:${l.success}`),
      [
        "crew_vendor:create:write:true",
        "crew_bill:create:write:true",
        "crew_bill:payment_check:read:true",
        "crew_bill:marked_paid:read:true",
        "crew_bill:delete:write:true",
        "crew_bill:deleted_in_qb:read:true",
      ],
    );

    // A second workspace whose QuickBooks already holds the name: the retry
    // carries a disambiguated DisplayName rather than failing or duplicating.
    const collision = fakeQuickBooks();
    collision.state.vendorNameTaken = true;
    globalThis.fetch = collision.fetchImpl;
    const other = await prismaUnsafe.tenant.create({ data: { slug: "crew-vendors", name: "Crew Vendors", status: "ACTIVE" } });
    await prismaUnsafe.quickBooksConnection.create({
      data: { tenantId: other.id, realmId: "realm-2", connected: true, accessTokenEncrypted: encryptQuickBooksSecret("access"), accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000) },
    });
    const sam = await prismaUnsafe.crewMember.create({ data: { tenantId: other.id, name: "Sam Rivera", role: "Grip", email: "sam@example.com" } });
    const backfill = await withTenant({ tenantId: other.id }, () => sync.backfillCrewVendors());
    assert.equal(backfill.created, 1);
    assert.equal(backfill.items[0]?.outcome, "created");
    const names = collision.calls.filter((c) => c.method === "POST" && c.path === "/vendor").map((c) => (c.body as { DisplayName: string }).DisplayName);
    assert.deepEqual(names, ["Sam Rivera", "Sam Rivera (sam@example.com)"], "the retry carries a disambiguated name");
    assert.equal((await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: sam.id } })).qbVendorId, "V1");
    assert.equal((await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: crew.id } })).qbVendorId, "V1", "the first workspace's link is untouched");
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
