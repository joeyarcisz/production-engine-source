/**
 * The client-facing budget printed the stored rate key.
 *
 * app/budget/[token]/page.tsx rendered `{quantity} x {days}
 * {rateType.toLowerCase()}`, and seven of the eleven RateType values carry an
 * underscore, so a production fee or an insurance row (ordinary lines in a real
 * budget) reached the client as "1 x 1 percent_of_btl".
 *
 * The obvious repair, swapping in RATE_TYPE_LABELS, would have printed
 * "1 x 1% BTL" on those same rows: a number that reads as a one percent rate
 * when the stored rate is something else. That is worse than a raw key, so
 * percent rows drop the quantity and days they never had and return the plain
 * label alone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import type { RateType } from "@prisma/client";

import {
  formatBudgetRateBasis,
  PERCENT_RATE_TYPES,
  RATE_TYPE_LABELS,
} from "../../lib/catalog-constants";

const ALL_RATE_TYPES = Object.keys(RATE_TYPE_LABELS) as RateType[];

test("covers every RateType the schema defines", () => {
  // If a value is added to the enum without a label, the sweep below would
  // silently stop checking it.
  assert.ok(
    ALL_RATE_TYPES.length >= 11,
    `expected at least 11 rate types, found ${ALL_RATE_TYPES.length}`,
  );
});

test("no rate type reaches the client as a stored key", () => {
  for (const rt of ALL_RATE_TYPES) {
    const out = formatBudgetRateBasis(rt, 1, 1);
    assert.doesNotMatch(
      out,
      /_/,
      `${rt} printed an underscore on the client's budget: "${out}"`,
    );
    assert.notEqual(out.toLowerCase(), rt.toLowerCase(), `${rt} printed itself`);
    assert.notEqual(out.trim(), "", `${rt} printed nothing at all`);
  }
});

test("percent rows state the basis and claim no quantity", () => {
  for (const rt of PERCENT_RATE_TYPES) {
    const out = formatBudgetRateBasis(rt, 1, 1);
    assert.doesNotMatch(
      out,
      /\d/,
      `${rt} printed a number: "${out}". Quantity and days do not apply to a ` +
        "percent row, and a stray digit beside a percent sign reads as the rate.",
    );
    assert.match(out, /^Percent of /, `${rt} lost its plain label: "${out}"`);
  }
});

test("everything else keeps the quantity, the days and a unit", () => {
  assert.equal(formatBudgetRateBasis("DAY", 2, 3), "2 x 3 /day");
  assert.equal(formatBudgetRateBasis("PER_MILE", 1, 1), "1 x 1 /mi");
  assert.equal(formatBudgetRateBasis("FLAT", 1, 1), "1 x 1 flat");
  assert.equal(formatBudgetRateBasis("PER_PERSON", 4, 1), "4 x 1 /person");
});

test("an unrecognised value degrades to the numbers, never to itself", () => {
  const out = formatBudgetRateBasis("SOMETHING_NEW", 2, 1);
  assert.doesNotMatch(out, /SOMETHING_NEW|something_new/, `printed "${out}"`);
  assert.equal(out, "2 x 1");
});
