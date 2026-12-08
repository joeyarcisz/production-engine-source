import assert from "node:assert/strict";
import test from "node:test";
import { computeQuote } from "../../lib/vendor-quotes";

test("vendor quote totals are recomputed from integer cents", () => {
  const result = computeQuote([
    { description: "Camera package", quantity: 2, unitRateCents: 125_050 },
    { description: "Delivery", quantity: 1.5, unitRateCents: 10_000, sortOrder: 7 },
  ], 20_000);
  assert.equal(result.lines[0]?.lineTotalCents, 250_100);
  assert.equal(result.lines[1]?.lineTotalCents, 15_000);
  assert.equal(result.subtotalCents, 265_100);
  assert.equal(result.totalCents, 285_100);
  assert.equal(result.lines[1]?.sortOrder, 7);
});

test("vendor quote rounding happens once at the line boundary", () => {
  const result = computeQuote([{ description: "Partial day", quantity: 0.333, unitRateCents: 10_001 }], 0);
  assert.equal(result.lines[0]?.lineTotalCents, 3_330);
  assert.equal(result.totalCents, 3_330);
});
