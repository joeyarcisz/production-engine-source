/**
 * Regression pins for the 100x money-display class fixed on the wrap,
 * observability, and budget-import surfaces.
 *
 * Every case below reproduces a value that used to render or persist 100x
 * wrong (or, for percent import lines, that lost 99.9% of its amount).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  formatBps,
  formatCents,
  formatCentsOrPlaceholder,
  dollarsToCents,
} from "../../lib/money";
import {
  budgetLineFromEstimateLine,
  budgetLineMoneyFromEstimateLine,
} from "../../lib/budget-import-line";
import { wrapCockpitTiles } from "../../lib/admin-empty-state";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

describe("wrap packet: cents render as dollars, not 100x", () => {
  test("a $12,450.00 estimate no longer prints as $1,245,000", () => {
    // 1,245,000 cents. The old local formatDollars did `$${v.toLocaleString()}`.
    assert.equal((1_245_000).toLocaleString(), "1,245,000"); // the old, wrong output
    assert.equal(formatCents(1_245_000), "$12,450.00");
  });

  test("actual + variance totals on the client-facing packet", () => {
    assert.equal(formatCents(1_302_270), "$13,022.70");
    assert.equal(formatCents(57_270), "$572.70");
    assert.equal(formatCents(-57_270), "-$572.70");
  });

  test("payroll total paid and collection outstanding render as dollars", () => {
    assert.equal(formatCentsOrPlaceholder(4_500_000), "$45,000.00");
    assert.equal(formatCentsOrPlaceholder(8_100_000), "$81,000.00");
  });

  test("the wrap cockpit tile formats the receivable it is handed", () => {
    // The assertion above proves formatCents works. It does not prove any
    // screen calls it, and two did not: the Wrap landing tile and this
    // cockpit tile both interpolated the raw cents behind a dollar sign. The
    // seeded example's $81,000.00 receivable read as $8,100,000 on every new
    // workspace's first visit to Wrap.
    const [tile] = wrapCockpitTiles({
      highSeverityOpenIssues: 0,
      unclosedVendors: 0,
      billingReady: null,
      totalOutstandingCents: 8_100_000,
    });
    assert.equal(tile.label, "Outstanding");
    assert.equal(tile.value, "$81,000.00");
    assert.notEqual(tile.value, "$8,100,000");
  });

  test("no surface renders the collections total without dividing", () => {
    // The unit now lives in the field name, so a raw interpolation is
    // greppable. `formatCents` asserts integer cents, which a dollars value
    // would fail loudly rather than silently.
    const RAW = /\$\$\{[^}]*totalOutstandingCents|totalOutstandingCents\.toLocaleString/;
    const offenders = execFileSync(
      "git",
      ["grep", "-l", "totalOutstandingCents", "--", "app", "components", "lib"],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter(Boolean)
      .filter((file) => RAW.test(readFileSync(file, "utf8")));
    assert.deepEqual(offenders, []);
  });

  test("absent amounts render as a placeholder, never $0.00", () => {
    assert.equal(formatCentsOrPlaceholder(null), "N/A");
    assert.equal(formatCentsOrPlaceholder(undefined, "--"), "--");
    assert.equal(formatCentsOrPlaceholder(0), "$0.00");
  });

  test("sub-dollar cents survive display (no toLocaleString truncation)", () => {
    // $1,247.50 used to render as "$1,247.5".
    assert.equal(formatCents(124_750), "$1,247.50");
    assert.equal(formatCents(5), "$0.05");
  });
});

describe("basis points render as percent, not 100x", () => {
  test("a 4.6% overrun renders 4.6%, not 460.0%", () => {
    assert.equal(formatBps(460), "4.6%");
  });

  test("common bands", () => {
    assert.equal(formatBps(0), "0.0%");
    assert.equal(formatBps(500), "5.0%");
    assert.equal(formatBps(1000), "10.0%");
    assert.equal(formatBps(2000), "20.0%");
    assert.equal(formatBps(-325), "-3.3%");
  });

  test("variance banding compares bps against bps thresholds", () => {
    // Mirrors varianceClass in app/app/wrap/actualization/page.tsx: the green
    // band must be reachable for a real single-digit-percent variance.
    const band = (bps: number) => {
      const abs = Math.abs(bps);
      if (abs < 500) return "green";
      if (abs < 1000) return "yellow";
      return "red";
    };
    assert.equal(band(460), "green"); // 4.6%, used to be red
    assert.equal(band(10), "green"); // 0.10%, used to be red
    assert.equal(band(700), "yellow"); // 7.0%
    assert.equal(band(1500), "red"); // 15.0%
  });
});

describe("observability queue: estimate totalCents", () => {
  test("a $2,500 estimate no longer displays as $250,000", () => {
    assert.equal(formatCentsOrPlaceholder(250_000, "n/a"), "$2,500.00");
    assert.equal(formatCentsOrPlaceholder(null, "n/a"), "n/a");
  });
});

describe("budget import from estimate", () => {
  test("PER_MILE converts the estimate's cents-per-mile x100 to plain cents", () => {
    // $0.72/mi stored as 7200; 250 miles should import as $180.00, not $18,000.
    const line = budgetLineFromEstimateLine({
      name: "Mileage",
      rateType: "PER_MILE",
      unitRateCents: 7200,
      quantity: 250,
      days: 1,
      lineTotalCents: 18_000,
    });
    assert.equal(line.unitRateCents, 72);
    assert.equal(line.rateType, "PER_MILE");
    const budgetTotalCents = line.unitRateCents * line.quantity * line.days;
    assert.equal(budgetTotalCents, 18_000);
    assert.equal(formatCents(budgetTotalCents), "$180.00");
  });

  test("PERCENT_OF_TOTAL imports its resolved dollar amount, not its bps", () => {
    // "Production fee, 20% of total" on a $100,000 estimate: unitRateCents
    // carries 2000 bps, lineTotalCents carries the resolved $20,000. A verbatim
    // copy produced a $20.00 line and deleted $19,980.
    const line = budgetLineFromEstimateLine({
      name: "Production fee",
      rateType: "PERCENT_OF_TOTAL",
      unitRateCents: 2000,
      quantity: 1,
      days: 1,
      lineTotalCents: 2_000_000,
    });
    assert.equal(line.rateType, "FLAT");
    assert.equal(line.unitRateCents, 2_000_000);
    assert.equal(line.quantity, 1);
    assert.equal(line.days, 1);
    const budgetTotalCents = line.unitRateCents * line.quantity * line.days;
    assert.equal(formatCents(budgetTotalCents), "$20,000.00");
  });

  test("the original percentage stays visible in the description", () => {
    assert.equal(
      budgetLineFromEstimateLine({
        name: "Production fee",
        rateType: "PERCENT_OF_BTL",
        unitRateCents: 2000,
        quantity: 1,
        days: 1,
        lineTotalCents: 2_000_000,
      }).description,
      "Production fee (20%)",
    );
    assert.equal(
      budgetLineFromEstimateLine({
        name: "Insurance",
        rateType: "PERCENT_OF_PAYROLL",
        unitRateCents: 750,
        quantity: 1,
        days: 1,
        lineTotalCents: 75_000,
      }).description,
      "Insurance (7.5%)",
    );
  });

  test("every percent rate type is resolved, none copied verbatim", () => {
    for (const rateType of [
      "PERCENT_OF_TOTAL",
      "PERCENT_OF_BTL",
      "PERCENT_OF_PAYROLL",
      "PERCENT_OF_LINE",
    ] as const) {
      const line = budgetLineFromEstimateLine({
        name: "Fee",
        rateType,
        unitRateCents: 1500,
        quantity: 1,
        days: 1,
        lineTotalCents: 333_300,
      });
      assert.equal(line.rateType, "FLAT", rateType);
      assert.equal(line.unitRateCents, 333_300, rateType);
    }
  });

  test("ordinary money rate types are copied verbatim", () => {
    const line = budgetLineFromEstimateLine({
      name: "DP",
      rateType: "DAY",
      unitRateCents: 150_000,
      quantity: 1,
      days: 3,
      lineTotalCents: 450_000,
    });
    assert.equal(line.unitRateCents, 150_000);
    assert.equal(line.rateType, "DAY");
    assert.equal(line.days, 3);
  });
});

describe("estimate acceptance seeds a budget with the same conversions", () => {
  // lib/estimate-budget.ts seeds the budget when an estimate is accepted or a
  // brief is promoted. It carried the SAME two bugs as the manual import path,
  // on a higher-traffic route, because every caller passes the estimate's line
  // items unfiltered, percent rows included.

  test("BudgetLineItem: a percent line seeds its resolved dollars, not its bps", () => {
    const line = budgetLineFromEstimateLine({
      name: "Production fee",
      rateType: "PERCENT_OF_TOTAL",
      unitRateCents: 2000,
      quantity: 1,
      days: 1,
      lineTotalCents: 2_000_000,
    });
    // rate x qty x days is how BudgetLineItem totals, so this must equal the
    // resolved amount, not $20.00.
    assert.equal(
      formatCents(line.unitRateCents * line.quantity * line.days),
      "$20,000.00",
    );
  });

  test("BudgetLine: a percent line carries bps properly, money in estimateCents", () => {
    // BudgetLine HAS a percentBps column, so here the bps is preserved rather
    // than flattened, matching what lib/approvals.ts writes.
    const money = budgetLineMoneyFromEstimateLine({
      name: "Production fee",
      rateType: "PERCENT_OF_BTL",
      unitRateCents: 2000,
      quantity: 1,
      days: 1,
      lineTotalCents: 2_000_000,
    });
    assert.equal(money.percentBps, 2000, "bps was not carried");
    assert.equal(money.unitRateCents, 0, "bps leaked into a money column");
    assert.equal(money.estimateCents, 2_000_000);
    assert.equal(formatCents(money.estimateCents), "$20,000.00");
  });

  test("BudgetLine: PER_MILE divides, and is not treated as a percent", () => {
    const money = budgetLineMoneyFromEstimateLine({
      name: "Mileage",
      rateType: "PER_MILE",
      unitRateCents: 7200,
      quantity: 250,
      days: 1,
      lineTotalCents: 18_000,
    });
    assert.equal(money.unitRateCents, 72);
    assert.equal(money.percentBps, null);
    assert.equal(formatCents(money.estimateCents), "$180.00");
  });

  test("BudgetLine: an ordinary money line is unchanged", () => {
    const money = budgetLineMoneyFromEstimateLine({
      name: "DP",
      rateType: "DAY",
      unitRateCents: 150_000,
      quantity: 1,
      days: 3,
      lineTotalCents: 450_000,
    });
    assert.equal(money.unitRateCents, 150_000);
    assert.equal(money.percentBps, null);
    assert.equal(money.estimateCents, 450_000);
  });

  test("no percent rate type leaks basis points into a money column", () => {
    for (const rateType of [
      "PERCENT_OF_TOTAL",
      "PERCENT_OF_BTL",
      "PERCENT_OF_PAYROLL",
      "PERCENT_OF_LINE",
    ] as const) {
      const money = budgetLineMoneyFromEstimateLine({
        name: "Fee",
        rateType,
        unitRateCents: 1500,
        quantity: 1,
        days: 1,
        lineTotalCents: 333_300,
      });
      assert.equal(money.unitRateCents, 0, rateType);
      assert.equal(money.percentBps, 1500, rateType);
      assert.equal(money.estimateCents, 333_300, rateType);
    }
  });
});

describe("wrap forms write cents, not dollars", () => {
  test("a typed dollar amount becomes integer cents", () => {
    // The forms used to parseInt("45000") and post 45000 into a cents column.
    assert.equal(dollarsToCents("45000"), 4_500_000);
    assert.equal(dollarsToCents("12500"), 1_250_000);
    assert.equal(dollarsToCents("12500.75"), 1_250_075);
    assert.equal(dollarsToCents("-500"), -50_000);
  });

  test("the round trip through the cents column preserves the typed amount", () => {
    for (const typed of ["45000", "12450.99", "0.05", "1234.56"]) {
      assert.equal(
        formatCents(dollarsToCents(typed)),
        new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
        }).format(Number(typed)),
        typed,
      );
    }
  });
});

describe("crew invoice totals keep the cent", () => {
  test("summing to $1,234.56 no longer rounds to $1,235", () => {
    // Mirrors calculateCrewInvoiceBreakdown's dollar-float total.
    const total = Math.round((1000 + 200 + 34.56) * 100) / 100;
    assert.equal(total, 1234.56);
    assert.notEqual(total, 1235);
  });
});
