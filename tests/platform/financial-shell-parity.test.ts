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

test("Money restores the donor paper shell and owner-language subnavigation", () => {
  const shell = read("components/admin/finance/FinancialOS.tsx");
  const cards = read("components/admin/finance/FinanceCardLayout.tsx");
  const nav = read("components/admin/finance/CockpitSubnav.tsx");
  assert.match(shell, /outerPaperClasses/);
  assert.match(shell, /centeredSectionClasses/);
  assert.match(shell, /FinanceSignalStrip/);
  assert.match(shell, /FinanceRecordTable/);
  assert.match(cards, /FinanceCardSignalStrip/);
  assert.match(cards, /FinanceCardRecordTable/);
  // The owner-language labels moved to lib/app-subnav.ts, which is what
  // CockpitSubnav now renders and, more to the point, what the guidance gate
  // walks: a Money tab has to have a written page of its own before it can
  // ship. The words are still the thing being pinned here. They are plain
  // English rather than the accounting nouns in the routes underneath them,
  // and "Getting paid" over /app/financials/revenue is the whole point.
  const subnav = read("lib/app-subnav.ts");
  assert.match(nav, /MONEY_SUBNAV\.destinations/);
  for (const label of [
    "Summary",
    "Invoices",
    "Cash",
    "Getting paid",
    "Bills",
    "Crew pay",
  ])
    assert.match(subnav, new RegExp(label));
  assert.doesNotMatch(nav, /["'`]\/admin\//);
  assert.doesNotMatch(subnav, /["'`]\/admin\//);
});

test("invoice records use donor table density and Production Engine destinations", () => {
  const table = read("components/admin/finance/InvoicesTable.tsx");
  assert.match(table, /hover:bg-card-border\/30/);
  assert.match(table, /InvoiceStatusTag/);
  assert.match(table, /\/app\/production\/projects/);
  assert.doesNotMatch(table, /["'`]\/admin\//);
});

test("Money overview, revenue, bills, and crew pay restore the donor operating pages", () => {
  const overview = read("app/app/financials/page.tsx");
  const revenue = read("app/app/financials/revenue/page.tsx");
  const procurement = read("app/app/financials/procurement/page.tsx");
  const payroll = read("app/app/financials/payroll/page.tsx");

  for (const marker of [
    "FinanceCardSignalStrip",
    "Crew pay",
    "Vendors and spending",
    "Money in and out",
    "getLatestQboSnapshots",
  ])
    assert.match(overview, new RegExp(marker));

  for (const [source, markers] of [
    [
      revenue,
      ["Turning work into cash", "Open leads", "Invoices to send and chase"],
    ],
    [
      procurement,
      ["Bills coming due", "Approved spending", "Who you need to pay"],
    ],
    [
      payroll,
      ["From wrap to paid", "Jobs ready to pay out", "Crew waiting to be paid"],
    ],
  ] as const) {
    assert.match(source, /FinanceOSPage/);
    assert.match(source, /runPageInTenantScope/);
    assert.doesNotMatch(source, /["'`]\/admin\//);
    for (const marker of markers) assert.match(source, new RegExp(marker));
  }
});

test("financial reports keep cents-native persistence at the donor UI boundary", () => {
  const ap = read("lib/ap-aging.ts");
  const backlog = read("lib/backlog-ar.ts");
  const pipeline = read("lib/pipeline-forecast.ts");
  assert.match(ap, /amountCents/);
  assert.match(backlog, /totalCents/);
  assert.match(pipeline, /valueLowCents/);
  assert.doesNotMatch(ap, /invoice\.amount\s*\*\s*100/);
});

test("document template library retains donor expandable field inspection", () => {
  const page = read("components/documents/ProductionDocumentLibrary.tsx");
  assert.match(page, /template\.sections\.map/);
  assert.match(page, /<details/);
  assert.match(page, /Preview fields/);
  assert.match(page, /field\.columns/);
  assert.match(page, /Use template/);
  assert.match(page, /\/app\/documents\/new/);
});
