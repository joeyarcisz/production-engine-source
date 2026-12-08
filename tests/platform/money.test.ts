/**
 * lib/money.ts, integer-cents money helpers (launch-plan convention #1:
 * "Money is integer cents, everywhere. No floats in schema or logic.")
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  assertCents,
  dollarsToCents,
  formatCents,
  sumCents,
  mulCents,
  applyBps,
} from "../../lib/money";

describe("assertCents", () => {
  test("returns integer cents unchanged", () => {
    assert.equal(assertCents(1999), 1999);
    assert.equal(assertCents(0), 0);
    assert.equal(assertCents(-500), -500);
  });

  test("throws on fractional cents", () => {
    assert.throws(() => assertCents(19.99));
  });

  test("throws on NaN / Infinity / unsafe integers", () => {
    assert.throws(() => assertCents(Number.NaN));
    assert.throws(() => assertCents(Number.POSITIVE_INFINITY));
    assert.throws(() => assertCents(2 ** 53));
  });
});

describe("dollarsToCents", () => {
  test("converts float dollars without drift", () => {
    assert.equal(dollarsToCents(19.99), 1999);
    assert.equal(dollarsToCents(0.1), 10);
    assert.equal(dollarsToCents(1234.56), 123456);
  });

  test("parses dollar strings with $ and commas", () => {
    assert.equal(dollarsToCents("19.99"), 1999);
    assert.equal(dollarsToCents("$1,234.56"), 123456);
    assert.equal(dollarsToCents("$0.10"), 10);
    assert.equal(dollarsToCents("299"), 29900);
  });

  test("handles negatives", () => {
    assert.equal(dollarsToCents(-12.34), -1234);
    assert.equal(dollarsToCents("-$12.34"), -1234);
  });

  test("rounds sub-cent input to the nearest cent", () => {
    assert.equal(dollarsToCents("10.005"), 1001);
    assert.equal(dollarsToCents(10.005), 1001);
  });

  test("throws on garbage", () => {
    assert.throws(() => dollarsToCents("not money"));
    assert.throws(() => dollarsToCents(""));
    assert.throws(() => dollarsToCents(Number.NaN));
  });
});

describe("sumCents", () => {
  test("sums exactly", () => {
    assert.equal(sumCents([1, 2, 3]), 6);
    assert.equal(sumCents([]), 0);
    // The classic float trap, impossible in cents: 10 + 20 = 30 exactly.
    assert.equal(sumCents([10, 20]), 30);
  });

  test("rejects fractional members", () => {
    assert.throws(() => sumCents([100, 0.5]));
  });
});

describe("mulCents", () => {
  test("multiplies by fractional quantities and rounds to a cent", () => {
    // 1.5 days at $33.33/day = $49.995 → $50.00
    assert.equal(mulCents(3333, 1.5), 5000);
    assert.equal(mulCents(1999, 2), 3998);
    assert.equal(mulCents(1999, 0), 0);
  });

  test("rejects non-integer cents and non-finite factors", () => {
    assert.throws(() => mulCents(19.99, 2));
    assert.throws(() => mulCents(1999, Number.NaN));
  });
});

describe("applyBps", () => {
  test("applies integer basis points (825 bps = 8.25%)", () => {
    assert.equal(applyBps(10000, 825), 825);
    assert.equal(applyBps(29900, 1750), 5233); // 17.5% markup on $299.00
    assert.equal(applyBps(0, 825), 0);
  });

  test("rejects fractional bps", () => {
    assert.throws(() => applyBps(10000, 8.25));
  });
});

describe("formatCents", () => {
  test("formats USD", () => {
    assert.equal(formatCents(123456), "$1,234.56");
    assert.equal(formatCents(0), "$0.00");
    assert.equal(formatCents(-1999), "-$19.99");
  });

  test("rejects fractional cents", () => {
    assert.throws(() => formatCents(19.99));
  });
});
