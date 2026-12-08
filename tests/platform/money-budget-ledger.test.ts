import assert from "node:assert/strict";
import test from "node:test";
import { lineGrandTotalCents } from "../../lib/budget-utils";
import { deriveBudgetTier, recommendedCadence } from "../../lib/budget-tier";

test("lineGrandTotalCents preserves cents, decimals, OT, and basis-point markup", () => {
  assert.equal(lineGrandTotalCents({
    unitRateCents: 72,
    quantity: 125.5,
    days: 1,
    overtimeRateCents: 108,
    overtimeHours: 2.25,
    markupBps: 1_250,
  }), 44_475);
});

test("lineGrandTotalCents rounds once at each calculated boundary", () => {
  assert.equal(lineGrandTotalCents({
    unitRateCents: 101,
    quantity: 1.5,
    days: 1,
    overtimeRateCents: 0,
    overtimeHours: 0,
    markupBps: 333,
  }), 157);
});

test("budget tiers use the upper estimate as the planning anchor", () => {
  assert.equal(deriveBudgetTier({ budgetLow: 80_000, budgetHigh: 120_000 }), "100k_to_300k");
  assert.equal(deriveBudgetTier({ budgetLow: null, budgetHigh: null }), "unknown");
  assert.match(recommendedCadence("over_1m"), /accounting/i);
});
