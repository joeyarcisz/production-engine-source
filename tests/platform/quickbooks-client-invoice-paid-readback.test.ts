/**
 * Clients pay the QuickBooks invoice, but nothing here ever learned that:
 * an invoice paid in QuickBooks sat at "sent" on the Money page and the
 * portal while the money was in the bank. The read side now pulls each
 * exported invoice back and files what QuickBooks shows paid as a receipt
 * through recordClientInvoicePayment, the one way money enters, so status,
 * ledger and overpayment guard behave exactly as for a hand-entered payment.
 *
 * Money never leaves this way: less paid in QuickBooks than recorded here is
 * logged for a human, not mirrored.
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

test("the readback runs from the scheduled read sync, the dashboard button, and a failed row's Retry", () => {
  assert.match(read("lib/quickbooks-read-sync.ts"), /refreshAllClientInvoicePaymentStatuses\(\)/);
  assert.match(read("app/api/admin/quickbooks/sync/client-payments/route.ts"), /refreshAllClientInvoicePaymentStatuses\(\)/);
  assert.match(read("components/admin/QBSyncDashboard.tsx"), /\/api\/admin\/quickbooks\/sync\/client-payments/);
  assert.match(read("app/api/admin/quickbooks/sync/route.ts"), /"payment_check" \? await refreshClientInvoicePaymentStatus\(entityId\)/);
  // Filed through the single payment seam, never a direct row write.
  const sync = read("lib/quickbooks-sync.ts");
  assert.match(sync, /await recordClientInvoicePayment\(\{/);
  assert.doesNotMatch(sync, /clientInvoicePayment\.create/);
});

test("a payment made in QuickBooks is filed here once, the invoice reads paid at zero balance, and reversals are never mirrored", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the paid-readback proof could not start a database; do not skip it in CI.");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const qb = { balance: { "QB-1": 1000, "QB-2": 0 } as Record<string, number>, deleted: new Set<string>(), reads: [] as string[] };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const id = url.pathname.match(/\/invoice\/([^/]+)$/)?.[1] ?? "";
    qb.reads.push(id);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (qb.deleted.has(id)) return json(400, { Fault: { Error: [{ code: "610", Detail: "Object Not Found" }] } });
    const balance = qb.balance[id] ?? 1000;
    return json(200, { Invoice: { Id: id, TotalAmt: 1000, Balance: balance, MetaData: { LastUpdatedTime: "2026-09-05T15:00:00Z" }, LinkedTxn: balance < 1000 ? [{ TxnId: "P-77", TxnType: "Payment" }] : [] } });
  }) as typeof fetch;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { encryptQuickBooksSecret } = await import("../../lib/quickbooks");
    const sync = await import("../../lib/quickbooks-sync");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "paid-readback", name: "Paid Readback", status: "ACTIVE" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    await prismaUnsafe.quickBooksConnection.create({
      data: { tenantId: tenant.id, realmId: "realm-1", connected: true, accessTokenEncrypted: encryptQuickBooksSecret("access"), accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000) },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Northstar", isDefault: true } });
    const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Dana", email: "dana@example.com" } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Launch film" } });
    const past = new Date(Date.now() - 86_400_000);
    const base = { tenantId: tenant.id, projectId: project.id, contactId: contact.id, currency: "USD", subtotalCents: 100_000, taxCents: 0, totalCents: 100_000, issuedAt: past };
    // Exported before the columns existed: the id lives only in the sync log.
    const open = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-1", status: "sent" } });
    await prismaUnsafe.qBSyncLog.create({ data: { tenantId: tenant.id, entityType: "client_invoice", entityId: open.id, action: "export", success: true, qbId: "QB-1" } });
    const settledInQb = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-2", status: "sent", qbInvoiceId: "QB-2" } });
    await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-3", status: "sent" } }); // never exported
    await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-4", status: "void", voidedAt: past, qbInvoiceId: "QB-4" } });

    // Nothing paid on QB-1; QB-2 is settled: one receipt files it in full.
    const first = await asTenant(() => sync.refreshAllClientInvoicePaymentStatuses());
    assert.deepEqual(first, { checked: 2, updated: 1, errors: 0, hasMore: false });
    assert.equal((await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id } })).qbInvoiceId, "QB-1", "the sync-log id is linked to the row");
    assert.deepEqual(qb.reads.sort(), ["QB-1", "QB-2"], "voids and unexported invoices are never polled");
    const paid = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: settledInQb.id }, include: { payments: true } });
    assert.equal(paid.status, "paid");
    assert.equal(paid.paidAt?.toISOString(), "2026-09-05T15:00:00.000Z");
    assert.equal(paid.payments.length, 1);
    assert.equal(paid.payments[0].amountCents, 100_000);
    assert.equal(paid.payments[0].method, "OTHER");
    assert.equal(paid.payments[0].reference, "QuickBooks payment P-77");
    assert.equal(paid.payments[0].idempotencyKey, "quickbooks_invoice_QB-2_100000");
    const ledger = await prismaUnsafe.revenueLedgerEntry.findMany({ where: { tenantId: tenant.id, clientInvoiceId: settledInQb.id, lifecycleStage: "paid", voidedAt: null } });
    assert.equal(ledger.length, 1, "the receipt reached the revenue ledger like a hand-entered payment");

    // A partial payment on QB-1 files the difference; the same state again files nothing.
    qb.balance["QB-1"] = 600;
    const partial = await asTenant(() => sync.refreshAllClientInvoicePaymentStatuses());
    assert.deepEqual(partial, { checked: 1, updated: 1, errors: 0, hasMore: false }, "the paid invoice left the poll");
    let row = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id }, include: { payments: true } });
    assert.equal(row.status, "sent");
    assert.deepEqual(row.payments.map((p) => p.amountCents), [40_000]);
    const again = await asTenant(() => sync.refreshAllClientInvoicePaymentStatuses());
    assert.deepEqual(again, { checked: 1, updated: 0, errors: 0, hasMore: false });
    row = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id }, include: { payments: true } });
    assert.equal(row.payments.length, 1, "the same QuickBooks state never files twice");

    // The producer had already recorded part of the money by hand: only the remainder is filed.
    const { recordClientInvoicePayment } = await import("../../lib/client-invoice-payment");
    await asTenant(() => recordClientInvoicePayment({ invoiceId: open.id, amountCents: 30_000, receivedAt: past, method: "CHECK", idempotencyKey: "by-hand-1" }));
    qb.balance["QB-1"] = 0;
    const rest = await asTenant(() => sync.refreshClientInvoicePaymentStatus(open.id));
    assert.deepEqual(rest, { success: true, paid: true, changed: true });
    row = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id }, include: { payments: { orderBy: { createdAt: "asc" } } } });
    assert.equal(row.status, "paid");
    assert.deepEqual(row.payments.map((p) => p.amountCents), [40_000, 30_000, 30_000], "QuickBooks' 100,000 paid less the 70,000 already here");

    // A reversal in QuickBooks is logged, never mirrored as a reversal here.
    qb.balance["QB-1"] = 500;
    await prismaUnsafe.clientInvoice.update({ where: { id: open.id }, data: { status: "sent" } });
    const reversed = await asTenant(() => sync.refreshClientInvoicePaymentStatus(open.id));
    assert.deepEqual(reversed, { success: true, paid: false, changed: false });
    row = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id }, include: { payments: true } });
    assert.equal(row.payments.length, 3, "no reversal row was written");
    const warned = await prismaUnsafe.qBSyncLog.findFirst({ where: { tenantId: tenant.id, entityType: "payment_check", entityId: open.id, error: { contains: "is recorded here" } } });
    assert.ok(warned, "the disagreement is logged for a human");

    // Deleted inside QuickBooks: flagged once, then left alone.
    qb.deleted.add("QB-1");
    const gone = await asTenant(() => sync.refreshAllClientInvoicePaymentStatuses());
    assert.deepEqual(gone, { checked: 1, updated: 1, errors: 0, hasMore: false });
    row = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: open.id }, include: { payments: true } });
    assert.equal(row.qbInvoiceSyncStatus, "deleted_in_qb");
    assert.equal(row.qbInvoiceId, "QB-1", "the link is kept for the audit trail");
    assert.deepEqual(await asTenant(() => sync.refreshAllClientInvoicePaymentStatuses()), { checked: 0, updated: 0, errors: 0, hasMore: false });
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
