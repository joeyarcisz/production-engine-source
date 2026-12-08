import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The one-click deposit and balance invoices must land the producer on the
 * invoice they just created.
 *
 * BillingActionButton posts to the project's from-action route, which
 * creates a ClientInvoice and returns its id. The button then navigated to
 * /app/documents/<id>, a page keyed by Document id, which answered every
 * successful click with "This record is gone". The invoice existed; the
 * producer had no way to know. The donor's button goes to its documents page
 * because its route writes a Document; this route does not.
 */

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const BUTTON = "components/admin/billing/BillingActionButton.tsx";
const ROUTE = "app/api/production/projects/[id]/invoices/from-action/route.ts";

test("the from-action route creates a project invoice, not a document", () => {
  const route = read(ROUTE);
  assert.match(route, /tx\.clientInvoice\.create\(/);
  assert.doesNotMatch(route, /\.document\.create\(/);
});

test("the billing action button lands on the project invoice page", () => {
  const button = read(BUTTON);
  assert.match(button, /router\.push\(`\/app\/production\/projects\/\$\{projectId\}\/invoicing\/\$\{data\.id\}`\)/);
  assert.doesNotMatch(button, /\/app\/documents\/\$\{data\.id\}/);
});
