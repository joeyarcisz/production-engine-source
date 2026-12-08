import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

// Main's six-column surface wins over the donor's five: a producer reading the
// roll-up needs the balance and what was received, and the paid-beta e2e
// journey reads both off this row.
test("Money invoices keep the six-column decision surface", () => {
  const table = read("components/admin/finance/InvoicesTable.tsx");

  for (const heading of ["Invoice", "Project", "Total", "Balance", "Status", "Due"]) {
    assert.match(table, new RegExp(`>\\s*${heading}\\s*<`));
  }
  assert.match(table, /formatInvoiceCents\(row\.balanceCents, row\.currency\)/);
  assert.match(table, /formatInvoiceCents\(row\.receivedCents, row\.currency\)\} received/);
  assert.match(table, /const colSpan = showProject \? 6 : 5/);
  assert.match(
    table,
    // The label is main's teaching sentence, not the donor's: empty-states-teach.test.ts pins it.
    /emptyLabel = "No invoices yet\. An invoice is raised on a project/,
  );
});

test("tenant invoice rows surface open QuickBooks drift like GLM", () => {
  const page = read("app/app/financials/invoices/page.tsx");
  const table = read("components/admin/finance/InvoicesTable.tsx");

  assert.match(page, /prisma\.qbReconcileAlert\.findMany/);
  assert.match(page, /resolvedAt: null/);
  assert.match(page, /clientInvoiceId/);
  assert.match(page, /qbDrift:/);
  assert.match(table, /row\.qbDrift/);
  assert.match(table, /QB \$\{formatInvoiceCents\(row\.qbDrift\.qbTotalCents/);
  assert.match(table, /href="\/app\/financials\/qb-reconcile"/);
});
