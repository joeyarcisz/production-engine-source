/**
 * The "+N example" notes and "left out" sentences on the finance pages.
 *
 * Every count and money number on these pages leaves the guided example jobs
 * out (SYNTHETIC_MONEY_RULE in lib/example-project.ts), while the lists under
 * them keep the example rows. A new workspace therefore read "Open: 0",
 * "Owed: $0" or "nothing falls due in the next 14 days" directly above lists of
 * example orders and bills, and Crew pay's headline said "need attention"
 * above a queue that said nothing did. These tests hold the helpers to their
 * wording and each page to using them.
 *
 * tests/platform/example-jobs-seed.integration.test.ts proves on a real schema
 * that the vendor readers split every row between the two sides.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { exampleLeftOutDetail, exampleTileNote } from "../../lib/example-project";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const VENDOR_PAGES = [
  {
    path: "app/app/vendors/purchase-orders/page.tsx",
    reader: "readPoTiles",
    labels: ["Open", "Over", "Authorized", "Invoiced"],
  },
  {
    path: "app/app/vendors/commitments/page.tsx",
    reader: "readCommitmentTiles",
    labels: ["Live", "Needs PO", "Committed"],
  },
  {
    path: "app/app/vendors/invoices/page.tsx",
    reader: "readInvoiceTiles",
    labels: ["Unpaid", "Overdue", "Ready", "Owed"],
  },
] as const;

test("a tile note says what the number left out, and nothing when it left nothing out", () => {
  assert.equal(exampleTileNote(0, "0"), null);
  assert.equal(exampleTileNote(-5, "-5"), null);
  assert.equal(exampleTileNote(Number.NaN, "NaN"), null);
  assert.equal(exampleTileNote(1, "1"), "+1 example");
  assert.equal(exampleTileNote(3, "3"), "+3 example");
  // Money passes its cents as the amount and the tile's own format as text.
  assert.equal(exampleTileNote(989_000, "$9,890"), "+$9,890 example");
});

test("the left-out sentence names only the claims the example jobs would have made", () => {
  assert.equal(exampleLeftOutDetail([]), null);
  assert.equal(exampleLeftOutDetail([{ count: 0, one: "bill", many: "bills" }]), null);
  assert.equal(
    exampleLeftOutDetail([{ count: 1, one: "bill due soon", many: "bills due soon" }]),
    "The example jobs are left out of this check: 1 bill due soon. They are listed below.",
  );
  assert.equal(
    exampleLeftOutDetail([
      { count: 0, one: "bill over budget", many: "bills over budget" },
      { count: 4, one: "bill due soon", many: "bills due soon" },
    ]),
    "The example jobs are left out of this check: 4 bills due soon. They are listed below.",
  );
  assert.equal(
    exampleLeftOutDetail([
      { count: 2, one: "a", many: "as" },
      { count: 1, one: "b", many: "bs" },
      { count: 3, one: "c", many: "cs" },
    ]),
    "The example jobs are left out of this check: 2 as, 1 b and 3 cs. They are listed below.",
  );
});

for (const page of VENDOR_PAGES) {
  test(`${page.path} reads both sides from one reader and notes every number`, () => {
    const source = read(page.path);
    assert.match(source, new RegExp(`${page.reader}\\(EXCLUDE_EXAMPLE_PROJECT_WHERE\\)`));
    assert.match(source, new RegExp(`${page.reader}\\(ONLY_EXAMPLE_PROJECT_WHERE\\)`));
    for (const label of page.labels) {
      const metric = new RegExp(`<Metric label="${label}"[^\\n]*exampleNote=\\{`);
      assert.match(source, metric, `the ${label} number must show its example note`);
    }
  });
}

test("Bills says which example bills its empty attention check left out", () => {
  const source = read("app/app/financials/procurement/page.tsx");
  assert.match(source, /project: ONLY_EXAMPLE_PROJECT_WHERE/);
  assert.match(source, /exampleLeftOutDetail\(\[/);
  assert.match(source, /None of your own bills are over 90 days late/);
  // Both sides count through the same two rules.
  assert.match(source, /exampleOpenPurchaseOrders\.filter\(isOverApproved\)/);
  assert.match(source, /exampleDueSoonEntries\.filter\(isDueSoon\)/);
});

test("Crew pay's headline counts the producer's own jobs, like the queue under it", () => {
  const source = read("app/app/financials/payroll/page.tsx");
  // The headline used to read the rendered list, which keeps the example jobs.
  assert.doesNotMatch(source, /closeoutsReadyToIssue: readyCloseouts\.length/);
  assert.match(source, /closeoutsReadyToIssue: readyCount,/);
  assert.match(source, /payrollRecords: ownCloseouts\.length \+ crewRows\.length,/);
  assert.match(source, /exampleLeftOutDetail\(\[/);
  assert.match(source, /state: "timecards_final", project: ONLY_EXAMPLE_PROJECT_WHERE/);
});
