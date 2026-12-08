/**
 * The client estimate portal must not show fee math or a line called
 * Contingency. Producers price the production fee, contingency, and
 * production insurance as separate percent-of-budget lines; a client should
 * see one dollar total per section, never the "N% of $X" arithmetic and never
 * the internal "Contingency" label.
 *
 * buildDisplayRows folds every row in the PRODUCTION_FEE category into one
 * "Production fee" row equal to the section subtotal (base fee + contingency
 * + any other percent line in that category). Other categories, including
 * Insurance, keep their own rows, with percent-basis rate text suppressed per
 * line via clientRateExpression.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  buildDisplayRows,
  clientRateExpression,
  type EstimateClientViewItem,
} from "../../components/admin/EstimateClientView";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

// The exact three percent lines the live portal was reported showing, plus a
// plain DAY line so the fixture also exercises an unaffected category.
const productionFee: EstimateClientViewItem = {
  id: "li-fee",
  name: "Production fee",
  category: "PRODUCTION_FEE",
  rateType: "PERCENT_OF_CREW",
  unitRate: 20,
  quantity: 1,
  days: 1,
  lineTotal: 5260,
};

const contingency: EstimateClientViewItem = {
  id: "li-contingency",
  name: "Contingency",
  category: "PRODUCTION_FEE",
  rateType: "PERCENT_OF_SUBTOTAL",
  unitRate: 8,
  quantity: 1,
  days: 1,
  lineTotal: 2464,
};

const insurance: EstimateClientViewItem = {
  id: "li-insurance",
  name: "Production insurance",
  category: "INSURANCE",
  rateType: "PERCENT_OF_SUBTOTAL",
  unitRate: 3,
  quantity: 1,
  days: 1,
  lineTotal: 924,
};

const camera: EstimateClientViewItem = {
  id: "li-camera",
  name: "Camera package",
  category: "GEAR",
  rateType: "DAY",
  unitRate: 1200,
  quantity: 1,
  days: 3,
  lineTotal: 3600,
};

test("a percent-basis line shows no rate/basis text", () => {
  assert.equal(clientRateExpression(productionFee), "");
  assert.equal(clientRateExpression(contingency), "");
  assert.equal(clientRateExpression(insurance), "");
  // A non-percent line is unaffected: it still gets its rate expression.
  assert.equal(clientRateExpression(camera), "$1,200/day × 3 days");
});

test("the production-fee category folds to one Production fee row", () => {
  const rows = buildDisplayRows("PRODUCTION_FEE", [productionFee, contingency]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Production fee");
  assert.equal(rows[0].lineTotal, 5260 + 2464);
  assert.equal(rows[0].rateExpression, "");
});

test("other categories, including Insurance, keep their own rows", () => {
  const insuranceRows = buildDisplayRows("INSURANCE", [insurance]);
  assert.equal(insuranceRows.length, 1);
  assert.equal(insuranceRows[0].name, "Production insurance");
  assert.equal(insuranceRows[0].lineTotal, 924);

  const gearRows = buildDisplayRows("GEAR", [camera]);
  assert.equal(gearRows.length, 1);
  assert.equal(gearRows[0].name, "Camera package");
  assert.equal(gearRows[0].lineTotal, 3600);
});

test("no client-facing row carries percent math or a Contingency label", () => {
  const allItems = [productionFee, contingency, insurance, camera];
  const groups = new Map<string, EstimateClientViewItem[]>();
  for (const item of allItems) {
    groups.set(item.category, [...(groups.get(item.category) ?? []), item]);
  }
  const rows = Array.from(groups.entries()).flatMap(([category, items]) =>
    buildDisplayRows(category as EstimateClientViewItem["category"], items),
  );

  for (const row of rows) {
    assert.ok(!row.rateExpression.includes("% of"));
    assert.notEqual(row.name, "Contingency");
  }

  // The section subtotal and grand total, computed from the same lineTotal
  // figures the display folds, are unchanged by the display-only regrouping.
  const total = allItems.reduce((sum, li) => sum + li.lineTotal, 0);
  const displayedTotal = rows.reduce((sum, row) => sum + row.lineTotal, 0);
  assert.equal(displayedTotal, total);
});

test("the token page header offers a Prepared for line", () => {
  const source = read("app/estimate/[token]/page.tsx");
  assert.ok(source.includes("Prepared for"));
});

test("the printable PDF hides the same fee math", () => {
  const source = read("lib/estimate-print.tsx");
  assert.match(source, /if \(li\.rateType\.startsWith\("PERCENT_OF_"\)\) return "";/);
  assert.match(source, /category !== "PRODUCTION_FEE"/);
  assert.match(source, /name: "Production fee"/);
});
