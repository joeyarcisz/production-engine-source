/**
 * The client portal showed nothing about money. The only payment surface was
 * an emailed link, so a client who lost the email had no way to pay from the
 * place they were told to look, and no way to see what was owed at all.
 *
 * The portal project page carries an Invoices card fed by a portal route. The
 * client pays the QuickBooks invoice, the way the donor's clients do: each
 * exported row links to the QuickBooks-hosted view-and-pay page
 * (Invoice.InvoiceLink), the same page the QuickBooks email opens, so the
 * portal and the email can never disagree. The card first linked the in-app
 * card checkout, which is not how this workspace's money moves.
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

test("the portal invoices route is session-gated and read-only", () => {
  const route = read("app/api/portal/projects/[projectId]/invoices/route.ts");
  assert.match(route, /withPortalRoute\(GET_inner\)/, "the route runs inside the client session's tenant scope");
  assert.match(route, /hasProjectAccess\(projectId\)/, "a client sees invoices only for projects they were granted");
  assert.doesNotMatch(route, /export const (POST|PATCH|PUT|DELETE)/, "paying happens in QuickBooks, not here");
});

test("the portal page loads invoices with the project and links each one to its QuickBooks pay page", () => {
  const page = read("app/portal/[projectId]/PortalProjectClient.tsx");
  assert.match(page, /fetch\(`\/api\/portal\/projects\/\$\{projectId\}\/invoices`\)/);
  assert.match(page, /aria-label="Invoices"/);
  assert.match(page, /href=\{inv\.payUrl\}/, "the button opens the QuickBooks view-and-pay page");
  assert.match(page, /View and pay in QuickBooks/);
  assert.doesNotMatch(page, /\/invoice\/\$\{|payPath/, "the portal no longer routes a client to the in-app card checkout");
  assert.match(page, /Invoices could not be loaded/, "a failed load must not read as nothing owed");
  const lib = read("lib/client-invoice-pay.ts");
  assert.match(lib, /payUrl: qb\.qbInvoiceLink/);
  const sync = read("lib/quickbooks-sync.ts");
  assert.match(sync, /include=invoiceLink/, "the link is the one QuickBooks issues, not one we build");
});

test("portal invoices carry what is owed and the QuickBooks link once QuickBooks has issued one", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the portal-invoices proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  // QuickBooks, reduced to the one read the portal makes: the invoice with
  // its InvoiceLink, which QuickBooks issues only once online payments are on.
  const reads: string[] = [];
  const linkFor: Record<string, string | undefined> = { "QB-2": "https://connect.intuit.com/pay/qb-2", "QB-3": undefined };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const match = url.pathname.match(/\/invoice\/([^/]+)$/);
    reads.push(`${match?.[1]}${url.search}`);
    const link = match ? linkFor[match[1]] : undefined;
    return new Response(JSON.stringify({ Invoice: { Id: match?.[1], ...(link ? { InvoiceLink: link } : {}) } }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { encryptQuickBooksSecret } = await import("../../lib/quickbooks");
    const { loadPortalInvoices } = await import("../../lib/client-invoice-pay");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "portal-money", name: "Portal Money", status: "ACTIVE" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    await prismaUnsafe.quickBooksConnection.create({
      data: { tenantId: tenant.id, realmId: "realm-1", connected: true, accessTokenEncrypted: encryptQuickBooksSecret("access"), accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000) },
    });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Northstar", isDefault: true } });
    const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Dana", email: "dana@example.com" } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Launch film" } });

    const future = new Date(Date.now() + 7 * 86_400_000);
    const past = new Date(Date.now() - 86_400_000);
    const base = { tenantId: tenant.id, projectId: project.id, contactId: contact.id, currency: "USD", subtotalCents: 100_000, taxCents: 0, totalCents: 100_000 };
    // Exported with the link already stored: no QuickBooks read needed.
    const stored = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-1", status: "sent", issuedAt: past, dueAt: future, qbInvoiceId: "QB-1", qbInvoiceLink: "https://connect.intuit.com/pay/qb-1" } });
    // Exported before the columns existed: the id lives only in the sync log.
    const logged = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-2", status: "sent", issuedAt: past } });
    await prismaUnsafe.qBSyncLog.create({ data: { tenantId: tenant.id, entityType: "client_invoice", entityId: logged.id, action: "export", success: true, qbId: "QB-2" } });
    await prismaUnsafe.clientInvoicePayment.create({ data: { tenantId: tenant.id, invoiceId: logged.id, kind: "RECEIPT", amountCents: 40_000, receivedAt: past, method: "OTHER", idempotencyKey: "k-2", payloadHash: "h-2" } });
    // Exported, but QuickBooks has not issued a link (online payments off).
    const noLinkYet = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-3", status: "sent", issuedAt: past, qbInvoiceId: "QB-3" } });
    // Never exported.
    const notSent = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-4", status: "sent", issuedAt: past } });
    const paid = await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-5", status: "paid", issuedAt: past, paidAt: past, qbInvoiceId: "QB-5" } });
    await prismaUnsafe.clientInvoicePayment.create({ data: { tenantId: tenant.id, invoiceId: paid.id, kind: "RECEIPT", amountCents: 100_000, receivedAt: past, method: "OTHER", idempotencyKey: "k-5", payloadHash: "h-5" } });
    await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-6", status: "draft" } });
    await prismaUnsafe.clientInvoice.create({ data: { ...base, number: "INV-7", status: "void", voidedAt: past } });

    const rows = await asTenant(() => loadPortalInvoices(project.id));
    const byId = new Map(rows.map((row) => [row.id, row]));
    assert.deepEqual([...byId.keys()].sort(), [stored.id, logged.id, noLinkYet.id, notSent.id, paid.id].sort(), "drafts and voids stay off the client's page");

    assert.equal(byId.get(stored.id)!.payUrl, "https://connect.intuit.com/pay/qb-1");
    assert.equal(byId.get(stored.id)!.clientMessage, null);
    assert.equal(byId.get(stored.id)!.dueCents, 100_000);

    assert.equal(byId.get(logged.id)!.payUrl, "https://connect.intuit.com/pay/qb-2", "an older export finds its id in the sync log and asks QuickBooks for the link");
    assert.equal(byId.get(logged.id)!.dueCents, 60_000, "what is owed is total less receipts");
    assert.equal(byId.get(logged.id)!.paidCents, 40_000);
    const backfilled = await prismaUnsafe.clientInvoice.findUniqueOrThrow({ where: { id: logged.id } });
    assert.equal(backfilled.qbInvoiceId, "QB-2");
    assert.equal(backfilled.qbInvoiceLink, "https://connect.intuit.com/pay/qb-2", "the link is stored so the next load does not read QuickBooks");

    assert.equal(byId.get(noLinkYet.id)!.payUrl, null);
    assert.match(byId.get(noLinkYet.id)!.clientMessage ?? "", /in QuickBooks/);
    assert.equal(byId.get(notSent.id)!.payUrl, null);
    assert.match(byId.get(notSent.id)!.clientMessage ?? "", /not been sent from QuickBooks/);
    assert.equal(byId.get(paid.id)!.payUrl, null);
    assert.equal(byId.get(paid.id)!.clientMessage, null, "settled is a state, not a refusal to explain");

    assert.deepEqual(reads.sort(), ["QB-2?include=invoiceLink&minorversion=75", "QB-3?include=invoiceLink&minorversion=75"], "only rows without a stored link and money still owed reach QuickBooks");

    // A second load reads QuickBooks only for the row still waiting on a link.
    reads.length = 0;
    await asTenant(() => loadPortalInvoices(project.id));
    assert.deepEqual(reads, ["QB-3?include=invoiceLink&minorversion=75"]);
  } finally {
    globalThis.fetch = realFetch;
    await db.stop();
  }
});
