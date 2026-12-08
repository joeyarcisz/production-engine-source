/**
 * A client invoice DOCUMENT mirrors to QuickBooks as its own invoice.
 *
 * The Invoicing tab's "Custom invoice" and the Money page's "New invoice"
 * open the client invoice document, the only invoice a producer can write
 * before the project has an accepted contract value. Its page has carried a
 * Mirror button since the donor, and the sync route answered it with a
 * sentence saying to go somewhere else, because the function behind the
 * name was an alias of the project-invoice sync and looked the document id
 * up as a ClientInvoice. The donor mirrors the document
 * (syncClientInvoiceDocumentToQB). This proves the same here, against a
 * fake QuickBooks: the customer, the item, the project's Class, the invoice
 * from the document's own rows, the ids written back, the log row, and the
 * honest answers when QuickBooks is not connected or the document is not an
 * invoice.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";
import { buildClientInvoiceDocumentPayload } from "../../lib/quickbooks-sync";

process.env.QUICKBOOKS_ENCRYPTION_KEY ??= "test-only-key-with-enough-entropy";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

type FakeCall = { method: string; path: string; body: Record<string, unknown> | null };

function fakeQuickBooks() {
  const calls: FakeCall[] = [];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    const route = url.pathname.replace(/^\/v3\/company\/[^/]+/, "");
    calls.push({ method, path: route + url.search, body });
    const query = url.searchParams.get("query") ?? "";
    if (route === "/query" && /FROM Account/.test(query)) return json(200, { QueryResponse: { Account: [{ Id: "41", Name: "Production Fee Income" }] } });
    if (route === "/query" && /FROM Item/.test(query)) return json(200, { QueryResponse: { Item: [{ Id: "I1", Name: "Production Services" }] } });
    if (route === "/query" && /FROM Class/.test(query)) return json(200, { QueryResponse: {} });
    if (route === "/class" && method === "POST") return json(200, { Class: { Id: "C1", Name: body?.Name } });
    if (route === "/customer" && method === "POST") return json(200, { Customer: { Id: `CU-${String(body?.DisplayName).replace(/\W+/g, "")}` } });
    if (route === "/invoice" && method === "POST") return json(200, { Invoice: { Id: "QB-INV-1", DocNumber: body?.DocNumber } });
    return json(404, { Fault: { Error: [{ code: "404", Detail: `unhandled ${method} ${route}` }] } });
  };
  return { calls, fetchImpl };
}

test("the sync route sends the document mirror to the document, not the project invoice", () => {
  const route = read("app/api/admin/quickbooks/sync/route.ts");
  assert.match(route, /entityType === "client_invoice_document" \? await syncClientInvoiceDocumentToQB\(entityId\)/);
  assert.doesNotMatch(route, /do not mirror to QuickBooks/);
  const sync = read("lib/quickbooks-sync.ts");
  assert.doesNotMatch(sync, /export const syncClientInvoiceDocumentToQB = syncClientInvoiceToQuickBooks/, "the alias that looked a document up as a ClientInvoice is gone");
  assert.match(read("components/documents/DocumentDetail.tsx"), /entityType: "client_invoice_document", entityId: doc\.id/);
});

test("the payload is the document's own rows, number, dates and tax", () => {
  const payload = buildClientInvoiceDocumentPayload({
    documentId: "cmdocument12345678",
    createdAt: new Date("2026-09-06T18:00:00Z"),
    projectName: "Bluebonnet Brand Film",
    poNumber: "PO-88",
    formData: {
      invoiceNumber: "INV-2026-007",
      dueDate: "2026-10-06",
      salesTax: "82.50",
      lineItems: [{ description: "Shoot day", qty: 2, unitPrice: 1500, amount: 3000 }],
    },
    rows: [{ description: "Shoot day", qty: 2, unitPrice: 1500, amount: 3000 }, { description: "", qty: 1, unitPrice: 0.1, amount: 0.1 }],
    qbCustomerId: "CU1",
    qbItemId: "I1",
    qbClassId: "C1",
  });
  assert.equal(payload.DocNumber, "INV-2026-007");
  assert.deepEqual(payload.CustomerRef, { value: "CU1" });
  assert.equal(payload.TxnDate, "2026-09-06");
  assert.equal(payload.DueDate, "2026-10-06");
  assert.equal(payload.EmailStatus, "NotSet", "QuickBooks must not email the client on its own");
  assert.deepEqual(payload.TxnTaxDetail, { TotalTax: 82.5 });
  assert.match(String(payload.PrivateNote), /Bluebonnet Brand Film[\s\S]*PO-88/);
  const lines = payload.Line as Record<string, unknown>[];
  assert.deepEqual(lines[0], {
    DetailType: "SalesItemLineDetail",
    Description: "Shoot day",
    Amount: 3000,
    SalesItemLineDetail: { ItemRef: { value: "I1" }, Qty: 2, UnitPrice: 1500, ClassRef: { value: "C1" } },
  });
  assert.equal((lines[1].SalesItemLineDetail as Record<string, unknown>).UnitPrice, 0.1);
  assert.equal(lines[1].Description, "Production services");
  // No number on the document: the id still gives QuickBooks a DocNumber.
  const unnumbered = buildClientInvoiceDocumentPayload({ documentId: "cmdocument12345678", createdAt: new Date("2026-09-06T18:00:00Z"), projectName: null, poNumber: null, formData: {}, rows: [{ description: "x", qty: 1, unitPrice: 5, amount: 5 }], qbCustomerId: "CU1", qbItemId: "I1", qbClassId: null });
  assert.equal(unnumbered.DocNumber, "PE-12345678");
  assert.equal(unnumbered.DueDate, "2026-09-06");
  assert.deepEqual(unnumbered.TxnTaxDetail, { TotalTax: 0 });
  assert.equal("ClassRef" in ((unnumbered.Line as Record<string, unknown>[])[0].SalesItemLineDetail as object), false);
});

test("a client invoice document becomes a QuickBooks invoice, and the honest answers hold", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the document mirror proof could not start a database; do not skip it in CI.");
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
    const { syncClientInvoiceDocumentToQB, SYNCING_FLAG } = await import("../../lib/quickbooks-sync");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "doc-mirror", name: "Doc Mirror", status: "ACTIVE" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    await prismaUnsafe.quickBooksConnection.create({
      data: { tenantId: tenant.id, realmId: "realm-1", connected: true, accessTokenEncrypted: encryptQuickBooksSecret("access"), accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000) },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Bluebonnet", isDefault: true } });
    const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Dana Ruiz", company: "Bluebonnet Outfitters", email: "dana@example.invalid" } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Bluebonnet Brand Film", contactId: contact.id } });
    const invoiceTemplate = await prismaUnsafe.documentTemplate.create({ data: { tenantId: tenant.id, name: "Client Invoice", slug: "client-invoice", category: "FINANCIAL", description: "Client invoice", fieldSchema: { sections: [] } } });
    const memoTemplate = await prismaUnsafe.documentTemplate.create({ data: { tenantId: tenant.id, name: "Crew Deal Memo", slug: "crew-deal-memo", category: "CREW", description: "Memo", fieldSchema: { sections: [] } } });
    const formData = { invoiceNumber: "INV-2026-001", dueDate: "2026-10-06", lineItems: [{ description: "Brand film production", qty: 1, unitPrice: 12000, amount: 12000 }] };
    const doc = await prismaUnsafe.document.create({ data: { tenantId: tenant.id, templateId: invoiceTemplate.id, projectId: project.id, status: "SENT", formData } });

    // (1) The mirror: customer from the project contact, item, class, invoice.
    const first = await asTenant(() => syncClientInvoiceDocumentToQB(doc.id));
    assert.deepEqual(first, { success: true, qbInvoiceId: "QB-INV-1", qbCustomerId: "CU-BluebonnetOutfitters" });
    const invoicePost = qb.calls.find((c) => c.method === "POST" && c.path === "/invoice");
    assert.ok(invoicePost, "an invoice was posted");
    assert.equal(invoicePost.body?.DocNumber, "INV-2026-001");
    assert.deepEqual(invoicePost.body?.CustomerRef, { value: "CU-BluebonnetOutfitters" });
    assert.equal(invoicePost.body?.DueDate, "2026-10-06");
    const line = (invoicePost.body?.Line as Record<string, unknown>[])[0];
    assert.equal(line.Amount, 12000);
    assert.deepEqual(line.SalesItemLineDetail, { ItemRef: { value: "I1" }, Qty: 1, UnitPrice: 12000, ClassRef: { value: "C1" } });
    const stored = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: doc.id } });
    assert.equal(stored.qbInvoiceId, "QB-INV-1");
    assert.equal(stored.qbInvoiceSyncStatus, "synced");
    assert.equal(stored.qbInvoiceSyncError, null);
    assert.ok(stored.qbInvoiceLastSyncedAt);
    assert.equal((await prismaUnsafe.contact.findUniqueOrThrow({ where: { id: contact.id } })).qbCustomerId, "CU-BluebonnetOutfitters");
    const log = await prismaUnsafe.qBSyncLog.findFirst({ where: { tenantId: tenant.id, entityType: "client_invoice_document", entityId: doc.id } });
    assert.equal(log?.success, true);
    assert.equal(log?.qbId, "QB-INV-1");

    // (2) A second mirror is the first one's answer, with no second invoice.
    const postsBefore = qb.calls.filter((c) => c.method === "POST" && c.path === "/invoice").length;
    assert.deepEqual(await asTenant(() => syncClientInvoiceDocumentToQB(doc.id)), { success: true, qbInvoiceId: "QB-INV-1" });
    assert.equal(qb.calls.filter((c) => c.method === "POST" && c.path === "/invoice").length, postsBefore);

    // (3) A standalone invoice with no contact gets a customer from its own client name.
    const standalone = await prismaUnsafe.document.create({ data: { tenantId: tenant.id, templateId: invoiceTemplate.id, status: "SENT", recipientEmail: "ap@example.invalid", formData: { clientName: "Lone Star Outdoor", lineItems: [{ description: "Edit", qty: 1, unitPrice: 800, amount: 800 }] } } });
    const third = await asTenant(() => syncClientInvoiceDocumentToQB(standalone.id));
    assert.equal(third.success, true, third.error);
    assert.equal(third.qbCustomerId, "CU-LoneStarOutdoor");
    const customerPost = qb.calls.find((c) => c.method === "POST" && c.path === "/customer" && c.body?.DisplayName === "Lone Star Outdoor");
    assert.deepEqual(customerPost?.body?.PrimaryEmailAddr, { Address: "ap@example.invalid" });

    // (4) Not an invoice: refused, nothing written.
    const memo = await prismaUnsafe.document.create({ data: { tenantId: tenant.id, templateId: memoTemplate.id, projectId: project.id, status: "SENT", formData: {} } });
    assert.deepEqual(await asTenant(() => syncClientInvoiceDocumentToQB(memo.id)), { success: false, error: "Only client invoice documents mirror to QuickBooks invoices" });
    assert.equal((await prismaUnsafe.document.findUniqueOrThrow({ where: { id: memo.id } })).qbInvoiceId, null);

    // (5) No rows: the claim is released, the status says why, the log has the failure.
    const empty = await prismaUnsafe.document.create({ data: { tenantId: tenant.id, templateId: invoiceTemplate.id, projectId: project.id, status: "SENT", formData: { lineItems: [] } } });
    assert.deepEqual(await asTenant(() => syncClientInvoiceDocumentToQB(empty.id)), { success: false, error: "The invoice has no line items to mirror" });
    const emptyRow = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: empty.id } });
    assert.equal(emptyRow.qbInvoiceId, null);
    assert.equal(emptyRow.qbInvoiceSyncStatus, "error");
    assert.equal(emptyRow.qbInvoiceSyncError, "The invoice has no line items to mirror");
    assert.notEqual(emptyRow.qbInvoiceId, SYNCING_FLAG);
    assert.equal((await prismaUnsafe.qBSyncLog.findFirst({ where: { entityId: empty.id } }))?.success, false);

    // (6) Another workspace without a connection is told so, and its row says so.
    const other = await prismaUnsafe.tenant.create({ data: { slug: "doc-mirror-2", name: "No Books" } });
    const otherTemplate = await prismaUnsafe.documentTemplate.create({ data: { tenantId: other.id, name: "Client Invoice", slug: "client-invoice", category: "FINANCIAL", description: "Client invoice", fieldSchema: { sections: [] } } });
    const otherDoc = await prismaUnsafe.document.create({ data: { tenantId: other.id, templateId: otherTemplate.id, status: "SENT", formData: { clientName: "X", lineItems: [{ description: "x", qty: 1, unitPrice: 1, amount: 1 }] } } });
    assert.deepEqual(await withTenant({ tenantId: other.id }, () => syncClientInvoiceDocumentToQB(otherDoc.id)), { success: false, error: "QuickBooks not connected" });
    assert.equal((await prismaUnsafe.document.findUniqueOrThrow({ where: { id: otherDoc.id } })).qbInvoiceSyncStatus, "not_connected");
    // And the first workspace's document is not reachable from the second.
    assert.deepEqual(await withTenant({ tenantId: other.id }, () => syncClientInvoiceDocumentToQB(doc.id)), { success: false, error: "Document not found" });
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
