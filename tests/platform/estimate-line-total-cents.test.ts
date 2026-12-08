import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { computeLineTotal, computeLineTotalCents } from "../../lib/estimate-utils";
import { computeLineTotalDollars, unitRateToCents } from "../../lib/estimate-line-math";
import { recomputeLineTotal } from "../../lib/estimate-money";
import { MONEY_INPUT_PROPS, parseMoneyToCents, roundToCents } from "../../lib/money-input";
import type { RateType } from "@prisma/client";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

/**
 * The write boundary these tests pin down, as the estimate routes now perform
 * it: dollars from the payload become integer cents ONCE, then all line math
 * happens in cents.
 */
function writeBoundary(
  unitRateDollars: number,
  quantity: number,
  days: number,
  rateType: RateType | string,
  referenceTotalCents?: number,
) {
  const unitRateCents = Math.round(unitRateDollars * 100);
  return {
    unitRateCents,
    lineTotalCents: computeLineTotalCents(
      unitRateCents,
      quantity,
      days,
      rateType,
      referenceTotalCents,
    ),
  };
}

test("a $1,234.56 flat line round-trips exactly", () => {
  const row = writeBoundary(1234.56, 1, 1, "FLAT");
  assert.equal(row.unitRateCents, 123456);
  // Pre-fix this stored 123500: Math.round(1234.56) * 100. 44 cents fabricated.
  assert.equal(row.lineTotalCents, 123456);
});

test("a $99.99 line round-trips exactly", () => {
  const row = writeBoundary(99.99, 1, 1, "FLAT");
  assert.equal(row.unitRateCents, 9999);
  // Pre-fix this stored 10000. A one-cent overcharge on every such line.
  assert.equal(row.lineTotalCents, 9999);
});

test("unit rate x qty x days reconciles to the stored line total", () => {
  const cases: Array<{
    rateType: RateType | string;
    unitRate: number;
    quantity: number;
    days: number;
    expected: number;
  }> = [
    { rateType: "FLAT", unitRate: 1234.56, quantity: 1, days: 1, expected: 123456 },
    { rateType: "HOUR", unitRate: 87.5, quantity: 10, days: 1, expected: 87500 },
    { rateType: "HOUR", unitRate: 33.33, quantity: 3, days: 2, expected: 19998 },
    { rateType: "DAY", unitRate: 1250.75, quantity: 1, days: 3, expected: 375225 },
    { rateType: "DAY", unitRate: 99.99, quantity: 2, days: 2, expected: 39996 },
  ];

  for (const c of cases) {
    const row = writeBoundary(c.unitRate, c.quantity, c.days, c.rateType);
    assert.equal(
      row.lineTotalCents,
      row.unitRateCents * c.quantity * c.days,
      `${c.rateType}: total must equal unitRate x qty x days`,
    );
    assert.equal(row.lineTotalCents, c.expected, `${c.rateType} expected cents`);
  }
});

test("PERCENT_OF_BTL applies basis points to a cents base", () => {
  // 20% of a $10,000.00 base. unitRate 20 -> 2000 bps in unitRateCents.
  const row = writeBoundary(20, 1, 1, "PERCENT_OF_BTL", 1_000_000);
  assert.equal(row.unitRateCents, 2000);
  assert.equal(row.lineTotalCents, 200_000);
  // Same integer path recomputeEstimateTotalsAndSyncScenario uses.
  assert.equal(
    row.lineTotalCents,
    Math.round((1_000_000 * row.unitRateCents) / 10_000),
  );
});

test("PER_MILE display value and stored total agree", () => {
  // Domain convention (lib/line-item.ts, lib/estimate-portal.ts): the PER_MILE
  // unitRate in the payload is CENTS per mile, so 67 means $0.67/mi and the
  // column stores cents-per-mile x 100.
  const row = writeBoundary(67, 120, 1, "PER_MILE");
  assert.equal(row.unitRateCents, 6700);

  // What the builder prints beside the row: unitRateCents / 100 recovers the
  // cents-per-mile figure, / 100 again gives dollars per mile.
  const displayDollarsPerMile = row.unitRateCents / 100 / 100;
  assert.equal(displayDollarsPerMile, 0.67);

  // Pre-fix this stored 8000 ($80.00): the dollar-domain Math.round threw away
  // the 40 cents before the * 100.
  assert.equal(row.lineTotalCents, 8040);
  assert.equal(
    row.lineTotalCents / 100,
    displayDollarsPerMile * 120,
    "printed rate x miles must equal the stored total",
  );
});

test("the dollar-domain computeLineTotal keeps cents", () => {
  assert.equal(computeLineTotal(1234.56, 1, 1, "FLAT" as RateType), 1234.56);
  assert.equal(computeLineTotal(99.99, 1, 1, "DAY" as RateType), 99.99);
  // PER_MILE: 67 cents per mile over 120 miles.
  assert.equal(computeLineTotal(67, 120, 1, "PER_MILE" as RateType), 80.4);
});

test("the AI-path recompute keeps cents too", () => {
  assert.equal(recomputeLineTotal(1234.56, 1, 1, "FLAT"), 1234.56);
  assert.equal(recomputeLineTotal(67, 120, 1, "PER_MILE"), 80.4);
});

test("estimate line-item routes compute the stored total in cents", () => {
  for (const file of [
    "app/api/estimates/[id]/route.ts",
    "app/api/estimates/[id]/items/route.ts",
    "app/api/estimates/[id]/items/[itemId]/route.ts",
  ]) {
    const source = read(file);
    assert.match(
      source,
      /computeLineTotalCents\(/,
      `${file} must compute the line total in integer cents`,
    );
    assert.doesNotMatch(
      source,
      /lineTotalCents: .*Math\.round\(lineTotal \* 100\)/,
      `${file} must not re-multiply an already-rounded dollar total`,
    );
  }
});

test("the estimate rate input accepts cents", () => {
  assert.equal(MONEY_INPUT_PROPS.step, "0.01");
  assert.equal(MONEY_INPUT_PROPS.inputMode, "decimal");
  assert.equal(parseMoneyToCents("1234.56"), 123456);
  assert.equal(parseMoneyToCents("99.99"), 9999);
  assert.equal(parseMoneyToCents(""), null);
  assert.equal(parseMoneyToCents("abc"), null);

  const source = read("components/admin/LineItemRow.tsx");
  assert.match(source, /MONEY_INPUT_PROPS/);
  assert.doesNotMatch(
    source,
    /step=\{isPerMile \? 0\.01 : isPercent \? 0\.5 : 1\}/,
    "the money rate input must not fall back to a whole-dollar step",
  );
});

test("the builder preview total renders two decimals", () => {
  const source = read("components/admin/LineItemRow.tsx");
  assert.match(source, /formatCents\(dollarsToCents\(item\.lineTotal\)\)/);
  assert.doesNotMatch(source, /item\.lineTotal\.toLocaleString\(\)/);
});

/**
 * The real invariant: the number the producer sees while editing must be the
 * number the database ends up holding. Client and server previously rounded in
 * a different ORDER (the server quantized the rate to cents first, the client
 * carried float precision through the multiply), so they drifted on any rate
 * that was not already an exact number of cents. Both now call the same
 * function, and this sweep is what keeps it that way.
 */
test("client preview equals server-stored cents across a rate/qty/day sweep", () => {
  const rates = [
    1.005, 2.675, 0.07, 33.33, 66.67, 1234.56, 99.99, 1_000_000.01,
    0.005, 0.015, 8.125, 750, 0.1, 19.999,
  ];
  const rateTypes = ["DAY", "HOUR", "FLAT", "PER_PERSON"];
  const disagreements: string[] = [];
  let compared = 0;

  for (const rateType of rateTypes) {
    for (const rate of rates) {
      for (let quantity = 1; quantity <= 5; quantity++) {
        for (let days = 1; days <= 7; days++) {
          // Client: the builder preview, in the donor dollar domain.
          const clientCents = Math.round(
            computeLineTotalDollars(rate, quantity, days, rateType) * 100,
          );
          // Server: the write boundary, straight to the column.
          const serverCents = computeLineTotalCents(
            unitRateToCents(roundToCents(rate)),
            quantity,
            days,
            rateType,
          );
          compared++;
          if (clientCents !== serverCents) {
            disagreements.push(
              `${rateType} rate=${rate} q=${quantity} d=${days}: client=${clientCents} server=${serverCents}`,
            );
          }
        }
      }
    }
  }

  assert.equal(compared, rates.length * rateTypes.length * 5 * 7);
  assert.deepEqual(
    disagreements.slice(0, 10),
    [],
    `${disagreements.length} of ${compared} combinations disagree`,
  );
});

test("the $1.005 case the orchestrator sweep caught", () => {
  // Pre-fix: client 201, server 200. $1.005 is not representable in a *Cents
  // column, so the rate quantizes to 100 cents BEFORE the multiply on both
  // sides, and the producer sees the total that will actually be stored.
  for (const [quantity, days] of [
    [1, 2],
    [1, 4],
    [1, 6],
    [2, 2],
  ]) {
    const clientCents = Math.round(
      computeLineTotalDollars(1.005, quantity, days, "DAY") * 100,
    );
    const serverCents = computeLineTotalCents(
      unitRateToCents(roundToCents(1.005)),
      quantity,
      days,
      "DAY",
    );
    assert.equal(clientCents, serverCents, `q=${quantity} d=${days}`);
    assert.equal(clientCents, 100 * quantity * days);
  }
});

test("the reported end-to-end case: 1234.56 at qty 1, days 2", () => {
  const clientCents = Math.round(
    computeLineTotalDollars(1234.56, 1, 2, "DAY") * 100,
  );
  const serverCents = computeLineTotalCents(
    unitRateToCents(roundToCents(1234.56)),
    1,
    2,
    "DAY",
  );
  assert.equal(clientCents, 246912);
  assert.equal(serverCents, 246912);
});

test("the builder sends the typed rate to the cent", () => {
  const source = read("app/app/estimates/EstimateBuilder.tsx");
  assert.doesNotMatch(
    source,
    /unitRate: Math\.round\(li\.unitRate\)/,
    "the save payload must not round the rate to a whole dollar",
  );
  assert.match(source, /unitRate: roundToCents\(li\.unitRate\)/);
});

test("client and server share one line-total implementation", () => {
  for (const file of [
    "components/admin/LineItemRow.tsx",
    "app/app/estimates/EstimateBuilder.tsx",
    "lib/estimate-money.ts",
    "lib/estimate-utils.ts",
  ]) {
    assert.match(
      read(file),
      /estimate-line-math/,
      `${file} must use the shared line-total math, not a parallel copy`,
    );
  }
});

test("every builder money surface renders cents", () => {
  const totals = read("components/admin/EstimateTotals.tsx");
  assert.match(totals, /formatCents\(dollarsToCents\(total\)\)/);
  assert.match(totals, /formatCents\(dollarsToCents\(margin\)\)/);
  assert.doesNotMatch(
    totals,
    /toLocaleString/,
    "whole-dollar rendering is what hid the dropped cents",
  );
});
