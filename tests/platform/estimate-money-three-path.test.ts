/**
 * lib/estimate-money.ts three-path layer, the deterministic money math under
 * the Minimum / Right / Premium estimator output:
 *  - per-path recompute (each path's percent lines resolve against ITS base)
 *  - prose money normalization with a cross-path allowed-value union
 *  - consistency validation with path-prefixed issue paths
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { computeLineTotalDollars } from "../../lib/estimate-line-math";

import {
  normalizeThreePathEstimateMoney,
  validateThreePathEstimateMoneyConsistency,
  threePathGrandTotals,
  type EstimateMoneyLineItem,
  type ThreePathEstimateMoneyInput,
} from "../../lib/estimate-money";

const dp = (days: number, unitRate: number): EstimateMoneyLineItem => ({
  name: "DP",
  category: "CREW",
  department: "Camera",
  rateType: "DAY",
  unitRate,
  quantity: 1,
  days,
  lineTotal: unitRate * days,
});

const fee = (percent: number): EstimateMoneyLineItem => ({
  name: "Production Fee",
  category: "PRODUCTION_FEE",
  rateType: "PERCENT_OF_BTL",
  unitRate: percent,
  quantity: 1,
  days: 1,
  lineTotal: 0,
});

function threePath(overrides: Partial<ThreePathEstimateMoneyInput> = {}): ThreePathEstimateMoneyInput {
  return {
    paths: {
      minimum: { lineItems: [dp(1, 1500)], notIncluded: ["Second shoot day"] },
      right: { lineItems: [dp(2, 1500), fee(25)], whyTheseNumbers: "Two full days." },
      premium: { lineItems: [dp(2, 2000), fee(25)] },
    },
    recommendationReason: "Right covers the brief.",
    priceMovers: [],
    warnings: [],
    assumptions: [],
    ...overrides,
  };
}

describe("normalizeThreePathEstimateMoney", () => {
  test("EV-054 quantizes the unit rate before extending two days", () => {
    assert.equal(computeLineTotalDollars(1.005, 1, 2, "DAY"), 2);
  });

  test("recomputes each path's percent lines against that path's own base", () => {
    const estimate = normalizeThreePathEstimateMoney(threePath());
    const totals = threePathGrandTotals(estimate);
    assert.equal(totals.minimum, 1500);
    assert.equal(totals.right, 3750); // 3000 + 25% BTL
    assert.equal(totals.premium, 5000); // 4000 + 25% BTL
  });

  test("keeps cross-path traceable dollar amounts in prose", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        recommendationReason: "Right lands at $3,750 against a $1,500 Minimum.",
      }),
    );
    assert.equal(
      estimate.recommendationReason,
      "Right lands at $3,750 against a $1,500 Minimum.",
    );
  });

  test("strips untraceable dollar amounts from every prose surface", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        warnings: ["Typical jobs like this run $9,999 in market."],
      }),
    );
    assert.ok(!estimate.warnings?.[0].includes("$9,999"));
  });

  test("normalizes path-level prose (whyTheseNumbers, notIncluded)", () => {
    const base = threePath();
    base.paths.right.whyTheseNumbers = "Roughly $8,888 of protection built in.";
    base.paths.minimum.notIncluded = ["A $7,777 insurance rider"];
    const estimate = normalizeThreePathEstimateMoney(base);
    assert.ok(!estimate.paths.right.whyTheseNumbers?.includes("$8,888"));
    assert.ok(!estimate.paths.minimum.notIncluded?.[0].includes("$7,777"));
  });

  test("keeps client-budget-context money verbatim in reconciliation surfaces (assumptions) even when the value is traceable", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        assumptions: ["Client budget of $3,750 assumed as the anchor."],
      }),
    );
    assert.equal(
      estimate.assumptions?.[0],
      "Client budget of $3,750 assumed as the anchor.",
    );
  });

  test("normalizes untraceable dollar amounts inside terms", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        terms: ["Overtime beyond ten hours billed at $5,432 per hour."],
      }),
    );
    assert.ok(!estimate.terms?.[0].includes("$5,432"));
  });

  test("keeps a budget-context benchmark dollar verbatim in the reconciliation-surface recommendationReason", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        recommendationReason:
          "The Right path lands at the $6,000 benchmark with a 3-person crew.",
      }),
    );
    assert.equal(
      estimate.recommendationReason,
      "The Right path lands at the $6,000 benchmark with a 3-person crew.",
    );
  });

  test("keeps a budget-context figure verbatim on a path surface (whyTheseNumbers)", () => {
    // Loop 3: budget-context dollars survive on every surface, not just
    // top-level reconciliation prose. A path narrative that names the client's
    // stated benchmark is honest reconciliation, not an untraceable invention;
    // stripping it to a placeholder token read as a broken template variable.
    const base = threePath();
    base.paths.right.whyTheseNumbers =
      "This lands at the $6,000 benchmark for a 3-person crew.";
    const estimate = normalizeThreePathEstimateMoney(base);
    assert.equal(
      estimate.paths.right.whyTheseNumbers,
      "This lands at the $6,000 benchmark for a 3-person crew.",
    );
  });

  test("keeps a computed total and the client's stated budget figure verbatim in reconciliation-surface warnings", () => {
    const estimate = normalizeThreePathEstimateMoney(
      threePath({
        paths: {
          minimum: { lineItems: [dp(1, 1500)] },
          right: {
            lineItems: [
              {
                name: "Package",
                category: "CREW",
                rateType: "FLAT",
                unitRate: 5800,
                quantity: 1,
                days: 1,
                lineTotal: 5800,
              },
            ],
          },
          premium: { lineItems: [dp(3, 2000)] },
        },
        warnings: [
          "Right lands at $5,800 against your stated $6,000 budget.",
        ],
      }),
    );
    assert.equal(
      estimate.warnings?.[0],
      "Right lands at $5,800 against your stated $6,000 budget.",
    );
  });

  test("still strips an untraceable dollar in a path surface (summary) with no budget-context wording", () => {
    const base = threePath();
    base.paths.right.summary =
      "Right lands at $40,000 for the full package.";
    const estimate = normalizeThreePathEstimateMoney(base);
    assert.equal(
      estimate.paths.right.summary,
      "Right lands at the amount shown for the full package.",
    );
  });

  test("makes a per-unit day-rate derivation traceable (new computedMoneyValues coverage)", () => {
    const base = threePath();
    base.paths.right.lineItems.push({
      name: "Camera Assistants",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 600,
      quantity: 2,
      days: 3,
      lineTotal: 3600,
    });
    base.paths.right.whyTheseNumbers =
      "That is $1,800 per assistant across the three days.";
    const estimate = normalizeThreePathEstimateMoney(base);
    assert.ok(estimate.paths.right.whyTheseNumbers?.includes("$1,800"));
  });

  test("makes a percent line's cross-category base traceable (new computedMoneyValues coverage)", () => {
    const base = threePath();
    base.paths.right.lineItems = [
      {
        name: "DP",
        category: "CREW",
        department: "Camera",
        rateType: "DAY",
        unitRate: 1500,
        quantity: 1,
        days: 2,
        lineTotal: 3000,
      },
      {
        name: "Set Dresser",
        category: "ART_DEPARTMENT",
        rateType: "DAY",
        unitRate: 800,
        quantity: 1,
        days: 2,
        lineTotal: 1600,
      },
      {
        name: "Production Fee",
        category: "PRODUCTION_FEE",
        rateType: "PERCENT_OF_BTL",
        unitRate: 25,
        quantity: 1,
        days: 1,
        lineTotal: 1150,
      },
    ];
    base.paths.right.whyTheseNumbers =
      "The 25% production fee is based on $4,600 of below-the-line costs.";
    const estimate = normalizeThreePathEstimateMoney(base);
    assert.ok(estimate.paths.right.whyTheseNumbers?.includes("$4,600"));
  });

  // The historical band dollars reach only the platform owner, through the
  // price check (lib/estimate-price-check). Prose is written for anyone who
  // sees the estimate, so a band figure in it is as untraceable as any other.
  test("does not trace a historical calibration band figure", () => {
    const base = threePath();
    base.paths.right.whyTheseNumbers =
      "Historical jobs like this typically land near $3,518.";
    const withBandContext = {
      ...base,
      projectType: "Vehicle",
      title: "Product Launch",
    };
    const estimate = normalizeThreePathEstimateMoney(withBandContext);
    assert.ok(!estimate.paths.right.whyTheseNumbers?.includes("$3,518"));
  });
});

describe("validateThreePathEstimateMoneyConsistency", () => {
  test("passes a consistent three-path estimate", () => {
    const estimate = normalizeThreePathEstimateMoney(threePath());
    const { issues } = validateThreePathEstimateMoneyConsistency(estimate);
    assert.deepEqual(issues, []);
  });

  test("flags a tampered line total with a path-prefixed issue path", () => {
    const estimate = normalizeThreePathEstimateMoney(threePath());
    estimate.paths.right.lineItems[0].lineTotal = 9999;
    const { issues } = validateThreePathEstimateMoneyConsistency(estimate);
    assert.equal(issues.length >= 1, true);
    assert.equal(issues[0].code, "line_total_mismatch");
    assert.equal(issues[0].path, "paths.right.lineItems[0].lineTotal");
  });

  test("flags untraceable prose money in a path surface", () => {
    const estimate = normalizeThreePathEstimateMoney(threePath());
    estimate.paths.premium.whyTheseNumbers = "This buys $6,543 of coverage.";
    const { issues } = validateThreePathEstimateMoneyConsistency(estimate);
    assert.ok(
      issues.some(
        (issue) =>
          issue.code === "untraceable_prose_money" &&
          issue.path === "paths.premium.whyTheseNumbers",
      ),
    );
  });
});
