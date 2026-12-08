import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("app/app/financials/revenue/page.tsx", "utf8");

test("Revenue keeps GLM's complete actionable money rows", () => {
  assert.match(source, /const PREVIEW_LIMIT = 5/);
  assert.match(source, /function previewLabel/);
  assert.match(source, /backlog\.backlogRows\.map\(\(row\) => \(\{/);
  assert.match(source, /backlog\.arRows\.map\(\(row\) => \(\{/);
  assert.doesNotMatch(source, /billingRows[\s\S]*backlogRows\.slice\(0, 5\)/);
  assert.doesNotMatch(source, /billingRows[\s\S]*arRows\.slice\(0, 5\)/);
  assert.match(source, /invoiced \$\{formatCents\(row\.invoicedCents\)\}/);
  assert.match(source, /href: `\/app\/documents\/\$\{row\.invoiceId\}`/);
});

// A "Revenue keeps GLM's compact operating-state copy" test stood here. It
// required three single `emptyTitle="..."` props and forbade `noRevenueHistory`,
// which together are the page before its empty states were split. One title
// cannot say both "you have not billed anything yet" and "everything is paid",
// and those are the two situations a producer needs told apart. The row
// assertions above are the real parity and they still hold.
