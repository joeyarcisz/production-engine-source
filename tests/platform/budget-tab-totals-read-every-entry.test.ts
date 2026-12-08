import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The project Budget tab summed Committed, Actual, Received and every
 * per-category variance row from the same `take: 200` ledger reads that fill
 * its lists. Past 200 entries the margin silently described a window. The
 * route now ships unbounded groupBy sums as `ledgerTotals`, and the tab's
 * totals read those; the lists stay capped for display only.
 */
const route = readFileSync("app/api/production/projects/[id]/budget/route.ts", "utf8");
const tab = readFileSync("app/app/production/projects/[id]/tabs/BudgetTab.tsx", "utf8");

test("the budget route aggregates both ledgers without a take", () => {
  assert.match(
    route,
    /commitmentLedgerEntry\.groupBy\(\{ by: \["department", "lifecycleStage"\], where: \{ projectId: id, voidedAt: null \}, _sum: \{ amountCents: true \} \}\)/,
  );
  assert.match(
    route,
    /revenueLedgerEntry\.groupBy\(\{ by: \["lifecycleStage"\], where: \{ projectId: id, voidedAt: null \}, _sum: \{ amountCents: true \} \}\)/,
  );
  assert.match(route, /ledgerTotals: \{ commitments: commitmentTotals\.map/);
});

test("every total on the tab reads ledgerTotals, never the capped entry lists", () => {
  assert.match(tab, /sumCommitments\(ledgerTotals\.commitments, \["committed", "invoiced"\]\)/);
  assert.match(tab, /sumCommitments\(ledgerTotals\.commitments, \["paid"\]\)/);
  assert.match(tab, /sumReceivedRevenue\(ledgerTotals\.revenue\)/);
  assert.match(tab, /ledgerTotals\.commitments\.filter\(\(row\) => departmentMatches\(row\.department, cat\)\)/);
  assert.doesNotMatch(tab, /sumCommitments\(commitmentEntries/);
  assert.doesNotMatch(tab, /sumReceivedRevenue\(revenueEntries/);
  assert.doesNotMatch(
    tab,
    /commitmentEntries\.filter\([^)]*\)\.filter\([^)]*lifecycleStage/,
    "a per-category sum is reading the capped list again",
  );
});
