import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A client invoice must be able to reach QuickBooks from the product.
 *
 * The portal links the QuickBooks invoice for payment and the read sync files
 * QuickBooks payments here, but both start from an invoice that exists in
 * QuickBooks. The sync route accepted `client_invoice` and nothing in the UI
 * sent it: the dashboard's Retry needs a failed log row to retry, so a freshly
 * issued invoice had no path into the books at all. These pins keep the
 * invoice page's control wired to the route, and keep the route from
 * answering the document page's Mirror button with a schema 400.
 */

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const PAGE = "app/app/production/projects/[id]/invoicing/[invoiceId]/page.tsx";
const PANEL = "components/admin/finance/InvoiceQuickBooks.tsx";
const ROUTE = "app/api/admin/quickbooks/sync/route.ts";
const CARD = "components/system/QuickBooksConnectionDetail.tsx";

test("the invoice page renders the QuickBooks panel for an issued invoice", () => {
  const page = read(PAGE);
  assert.match(page, /import InvoiceQuickBooks from "@\/components\/admin\/finance\/InvoiceQuickBooks"/);
  assert.match(page, /<InvoiceQuickBooks\s/);
  assert.match(page, /qbInvoiceId=\{invoice\.qbInvoiceId\}/);
  assert.match(page, /qbInvoiceLink=\{invoice\.qbInvoiceLink\}/);
});

test("the panel mirrors through the sync route with the entity type it accepts", () => {
  const panel = read(PANEL);
  const route = read(ROUTE);
  assert.match(panel, /fetch\("\/api\/admin\/quickbooks\/sync"/);
  assert.match(panel, /post\("client_invoice"\)/);
  assert.match(panel, /post\("payment_check"\)/);
  const accepted = route.match(/z\.enum\(\[([^\]]+)\]\)/)?.[1] ?? "";
  assert.match(accepted, /"client_invoice"/);
  assert.match(accepted, /"payment_check"/);
  // The pay link the client sees opens in a new tab and never leaks the opener.
  assert.match(panel, /rel="noopener noreferrer"/);
  assert.doesNotMatch(panel, /\u2014/);
});

test("the document page's Mirror button reaches the document mirror, not a schema 400", () => {
  const route = read(ROUTE);
  const accepted = route.match(/z\.enum\(\[([^\]]+)\]\)/)?.[1] ?? "";
  assert.match(accepted, /"client_invoice_document"/);
  assert.match(route, /entityType === "client_invoice_document" \? await syncClientInvoiceDocumentToQB\(entityId\)/);
  assert.doesNotMatch(route, /do not mirror to QuickBooks/);
});

test("the connection card no longer claims invoices export on creation", () => {
  const card = read(CARD);
  assert.doesNotMatch(card, /exported when an invoice is created/);
  assert.match(card, /when you\s+mirror the invoice from its page/);
});
