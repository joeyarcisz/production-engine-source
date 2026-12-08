/**
 * Saturation budget tree -> PE budget lines. Only leaves carry their own
 * money, so account rollups and subtotals must never be copied, or the same
 * dollars land two or three times.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { mapSaturationBudget, SaturationMappingError } from "../../lib/saturation/map";
import type { SaturationBudgetLine, SaturationPhase } from "../../lib/saturation/client";

const phases: SaturationPhase[] = [
  { id: "phs_act", type: "actual", name: "Actual", sort: 2, isHidden: false },
  { id: "phs_old", type: "estimate", name: "Old", sort: 0, isHidden: true },
  { id: "phs_est", type: "estimate", name: "Estimate", sort: 1, isHidden: false },
];

// Saturation sends dollars; fixtures are written in cents for readability.
const usd = (cents: number) => ({ amount: cents / 100, currency: "USD" });

function line(
  id: string,
  parentId: string | null,
  sort: number,
  est: number,
  act: number,
  extra: Partial<SaturationBudgetLine> = {},
): SaturationBudgetLine {
  return {
    id,
    parentId,
    sort,
    type: "line",
    description: id,
    phaseTotals: { phs_est: usd(est), phs_act: usd(act), phs_old: usd(999_999) },
    ...extra,
  };
}

const tree: SaturationBudgetLine[] = [
  line("atl", null, 0, 150_000, 40_000, { type: "account", accountId: "1100", description: "Talent" }),
  line("director", "atl", 1, 100_000, 40_000, { accountId: "1110", path: "1100/1110", notes: "Flat deal" }),
  line("writer", "atl", 0, 50_000, 0),
  line("atl-sub", "atl", 2, 150_000, 40_000, { type: "subtotal" }),
  line("btl", null, 1, 20_000, 0, { type: "account", accountId: "2000", description: "Below the Line" }),
  line("empty", "btl", 0, 0, 0),
  line("camera", "btl", 1, 25_000, 0, { description: "Camera package" }),
  line("credit", "btl", 2, -5_000, 0, { type: "credit", description: "Tax credit" }),
  line("heading", null, 2, 0, 0, { type: "banner" }),
];

test("imports leaves only, in display order, filed under an AICP code", () => {
  const mapped = mapSaturationBudget(tree, phases);
  assert.deepEqual(
    mapped.lines.map((row) => [row.category, row.description, row.unitRateCents, row.actualCents]),
    [
      // The root account "Talent" places both of its lines in C.
      ["C", "writer", 50_000, 0],
      ["C", "director", 100_000, 40_000],
      // "Below the Line" places nothing, so the line's own name decides.
      ["G", "Camera package", 25_000, 0],
      // A credit is a fee row: it files under I without the keyword map, which
      // would read "Tax credit" as "EDIT" and put it in Post-Production.
      ["I", "Tax credit", -5_000, 0],
    ],
  );
  assert.equal(mapped.uncategorized, 0, "a fee row filed under I on purpose is not unplaced");
  assert.equal(mapped.estimateTotalCents, 170_000, "rollups and subtotals are not counted again");
  assert.equal(mapped.actualTotalCents, 40_000);
  assert.equal(mapped.skippedEmpty, 1);
  assert.equal(mapped.estimatePhaseId, "phs_est", "the visible estimate wins over a hidden one");
  assert.deepEqual(mapped.lines.map((row) => row.sortOrder), [0, 1, 2, 3]);
  assert.equal(mapped.lines[1]?.notes, "Flat deal\nSaturation account 1100/1110 (1100 Talent)");
});

test("Saturation dollars become cents, fractions included", () => {
  // A live Saturation workspace sent 1500 for a $1,500 line and 54980.9 for
  // an actual. Read as cents, every import would be 100 times too small.
  const live = [
    line("vo", null, 0, 0, 0, {
      description: "Voice Over",
      phaseTotals: { phs_est: { amount: 1500, currency: "USD" }, phs_act: { amount: 54980.9, currency: "USD" } },
    }),
  ];
  const mapped = mapSaturationBudget(live, phases);
  assert.equal(mapped.lines[0]?.unitRateCents, 150_000);
  assert.equal(mapped.lines[0]?.actualCents, 5_498_090);
});

test("an AICP Audio account files its lines under Post-Production", () => {
  // A live Saturation budget had an "S Audio" account whose five lines (VO
  // Record, 5.1 Mix, Music Licensing, Sound Design, Sound Effects) all fell
  // through to Insurance / Fees / Other.
  const audio = [
    line("s", null, 0, 0, 0, { type: "account", accountId: "S", description: "Audio" }),
    line("vo", "s", 0, 50_000, 0, { description: "VO Record" }),
    line("mix", "s", 1, 80_000, 0, { description: "5.1 Mix" }),
  ];
  const mapped = mapSaturationBudget(audio, phases);
  assert.deepEqual(mapped.lines.map((row) => row.category), ["H", "H"]);
  assert.equal(mapped.uncategorized, 0);
});

test("a budget with no actual phase imports actuals as unknown, not zero", () => {
  const mapped = mapSaturationBudget(tree, phases.filter((phase) => phase.type !== "actual"));
  assert.equal(mapped.actualTotalCents, null);
  assert.ok(mapped.lines.every((row) => row.actualCents === null));
});

test("every category is one the budget rollup counts", async () => {
  const { AICP_CATEGORIES } = await import("../../lib/production-types");
  const codes = new Set<string>(AICP_CATEGORIES.map((category) => category.code));
  for (const row of mapSaturationBudget(tree, phases).lines) {
    assert.ok(codes.has(row.category), `${row.description} landed in ${row.category}, which no total reads`);
  }
});

test("refuses a budget with no estimate phase", () => {
  assert.throws(
    () => mapSaturationBudget(tree, [phases[0]!]),
    SaturationMappingError,
  );
});

test("refuses a non-USD budget instead of importing wrong dollars", () => {
  const eur = [line("x", null, 0, 1_000, 0, { phaseTotals: { phs_est: { amount: 1_000, currency: "EUR" } } })];
  assert.throws(() => mapSaturationBudget(eur, phases), /EUR/);
});
