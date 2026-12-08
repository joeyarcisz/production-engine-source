/**
 * lib/line-item.ts, the shared LineItem schema + the server-side money math
 * (WS0). This is where the audit's money-convention minefield is defused:
 * the AI tool emits DOLLARS for DAY/HOUR/FLAT, CENTS for PER_MILE, and a
 * PERCENT NUMBER (lineTotal: 0) for percent types "the server recomputes".
 * Normalization converts everything to integer cents / integer bps and
 * recomputes totals; computeScenarioTotals resolves percent lines against
 * documented bases.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  generatedLineItemSchema,
  normalizeGeneratedLineItem,
  computeScenarioTotals,
  type NormalizedLineItem,
} from "../../lib/line-item";

function dayLine(over: Record<string, unknown> = {}) {
  return {
    name: "DP",
    category: "CREW",
    department: "Camera",
    rateType: "DAY",
    unitRate: 1500,
    quantity: 1,
    days: 2,
    lineTotal: 3000,
    notes: null,
    ...over,
  };
}

describe("generatedLineItemSchema", () => {
  test("parses the tool payload shape", () => {
    const parsed = generatedLineItemSchema.parse(dayLine({ baseRate: 1200, markupPercent: 25 }));
    assert.equal(parsed.name, "DP");
    assert.equal(parsed.rateType, "DAY");
  });

  test("rejects unknown categories", () => {
    assert.throws(() => generatedLineItemSchema.parse(dayLine({ category: "NOT_A_BUCKET" })));
  });
});

describe("normalizeGeneratedLineItem", () => {
  test("DAY lines: dollars → cents, totals recomputed", () => {
    const { line, warnings } = normalizeGeneratedLineItem(generatedLineItemSchema.parse(dayLine()));
    assert.equal(line.unitRateCents, 150_000);
    assert.equal(line.lineTotalCents, 300_000);
    assert.equal(line.percentBps, null);
    assert.deepEqual(warnings, []);
  });

  test("model-math drift: computed total wins, warning emitted", () => {
    const { line, warnings } = normalizeGeneratedLineItem(
      generatedLineItemSchema.parse(dayLine({ lineTotal: 2900 }))
    );
    assert.equal(line.lineTotalCents, 300_000, "recomputed value is the truth");
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /DP/);
  });

  test("fractional quantity (half day rig)", () => {
    const { line } = normalizeGeneratedLineItem(
      generatedLineItemSchema.parse(dayLine({ unitRate: 1000, quantity: 0.5, days: 1, lineTotal: 500 }))
    );
    assert.equal(line.lineTotalCents, 50_000);
  });

  test("PER_MILE: generated unitRate is the cents-per-mile number, stored x100", () => {
    const { line, warnings } = normalizeGeneratedLineItem(
      generatedLineItemSchema.parse(
        dayLine({
          name: "Mileage",
          category: "TRAVEL",
          rateType: "PER_MILE",
          unitRate: 73,
          quantity: 100,
          days: 1,
          lineTotal: 73,
        })
      )
    );
    // Row convention (items route + estimate-utils' /100 recompute branch):
    // $0.73/mi persists as 7300 in unitRateCents; the line total stays true
    // cents (100 miles x $0.73 = $73.00).
    assert.equal(line.unitRateCents, 7_300);
    assert.equal(line.lineTotalCents, 7_300);
    assert.deepEqual(warnings, []);
  });

  test("percent lines: percent number → bps, total deferred to scenario math", () => {
    const { line, warnings } = normalizeGeneratedLineItem(
      generatedLineItemSchema.parse(
        dayLine({
          name: "Production Fee",
          category: "PRODUCTION_FEE",
          rateType: "PERCENT_OF_BTL",
          unitRate: 25,
          quantity: 1,
          days: 1,
          lineTotal: 0,
        })
      )
    );
    assert.equal(line.percentBps, 2_500);
    assert.equal(line.unitRateCents, 0);
    assert.equal(line.lineTotalCents, 0);
    assert.deepEqual(warnings, []);
  });
});

describe("computeScenarioTotals", () => {
  function norm(raw: Record<string, unknown>): NormalizedLineItem {
    return normalizeGeneratedLineItem(generatedLineItemSchema.parse(raw)).line;
  }

  const lines: NormalizedLineItem[] = [
    norm(dayLine({ name: "Director Fee", category: "ABOVE_THE_LINE", rateType: "FLAT", unitRate: 5000, baseRate: 4000, quantity: 1, days: 1, lineTotal: 5000 })),
    norm(dayLine({ baseRate: 1200 })), // CREW DP bills $3,000; cost is $2,400
    norm(dayLine({ name: "Prep producer", category: "PRE_PRO", rateType: "DAY", unitRate: 1000, baseRate: 800, quantity: 1, days: 1, lineTotal: 1000 })),
    norm(dayLine({ name: "On-camera talent", category: "TALENT", rateType: "DAY", unitRate: 1000, baseRate: 900, quantity: 1, days: 1, lineTotal: 1000 })),
    norm(dayLine({ name: "Art director", category: "ART_DEPARTMENT", rateType: "DAY", unitRate: 900, baseRate: 700, quantity: 1, days: 1, lineTotal: 900 })),
    norm(dayLine({ name: "Safety officer", category: "SAFETY", rateType: "DAY", unitRate: 600, baseRate: 500, quantity: 1, days: 1, lineTotal: 600 })),
    norm(dayLine({ name: "Owner producer", category: "ABOVE_THE_LINE", rateType: "DAY", unitRate: 1000, baseRate: 1000, quantity: 1, days: 1, lineTotal: 1000, isOwnerLabor: true })),
    norm(dayLine({ name: "Camera package", category: "GEAR", rateType: "DAY", unitRate: 2000, baseRate: 1500, quantity: 1, days: 1, lineTotal: 2000 })),
    norm(dayLine({ name: "Production Fee", category: "PRODUCTION_FEE", rateType: "PERCENT_OF_BTL", unitRate: 25, quantity: 1, days: 1, lineTotal: 0 })),
    norm(dayLine({ name: "Insurance", category: "INSURANCE", rateType: "PERCENT_OF_TOTAL", unitRate: 3, quantity: 1, days: 1, lineTotal: 0 })),
    norm(dayLine({ name: "Payroll burden", category: "PAYROLL", rateType: "PERCENT_OF_PAYROLL", unitRate: 20, quantity: 1, days: 1, lineTotal: 0 })),
  ];

  const result = computeScenarioTotals(lines);

  test("bases: billed subtotal, cost BTL, and all six labor categories minus owner labor", () => {
    assert.equal(result.subtotalCents, 1_450_000); // billed non-percent subtotal
    assert.equal(result.btlBaseCents, 680_000); // pre-markup cost, excluding ATL/fee/insurance/payroll
    assert.equal(result.payrollBaseCents, 930_000); // six labor cost categories, excluding $1,000 owner labor
  });

  test("percent lines resolve against their bases", () => {
    const byName = new Map(result.lines.map((l) => [l.name, l]));
    assert.equal(byName.get("Production Fee")?.lineTotalCents, 170_000); // 25% of $6,800 cost BTL
    assert.equal(byName.get("Insurance")?.lineTotalCents, 43_500); // 3% of $14,500 billed subtotal
    assert.equal(byName.get("Payroll burden")?.lineTotalCents, 186_000); // 20% of $9,300 labor cost
  });

  test("total = non-percent subtotal + resolved percent lines", () => {
    assert.equal(result.totalCents, 1_849_500);
  });

  test("non-percent lines pass through unchanged, order preserved", () => {
    assert.equal(result.lines[0].name, "Director Fee");
    assert.equal(result.lines[0].lineTotalCents, 500_000);
    assert.equal(result.lines[1].lineTotalCents, 300_000);
    assert.equal(result.lines.length, lines.length);
  });

  test("empty scenario is all zeros", () => {
    const empty = computeScenarioTotals([]);
    assert.equal(empty.subtotalCents, 0);
    assert.equal(empty.totalCents, 0);
  });
});
