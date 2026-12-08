import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  enforceEstimateBudgetGuard,
  fittingPaths,
  type ClientBudget,
  type RepairResult,
} from "../../lib/estimator-budget-guard";
import { threePathGrandTotals } from "../../lib/estimate-money";
import type {
  EstimatePathKey,
  GenerateEstimateInput,
} from "../../lib/estimator-tools";

type LineItem = GenerateEstimateInput["paths"]["right"]["lineItems"][number];
type RepairCallback = NonNullable<
  Parameters<typeof enforceEstimateBudgetGuard>[0]["repairFn"]
>;

function line(name: string, unitRate: number): LineItem {
  return {
    name,
    category: "CREW",
    department: "Production",
    rateType: "FLAT",
    unitRate,
    quantity: 1,
    days: 1,
    lineTotal: unitRate,
    notes: null,
    rateBasis: "Test fixture rate basis",
    sourceClass: "official_rate_reference",
    confidence: "high",
  };
}

function buildEstimate(
  rates: Partial<Record<EstimatePathKey, number[]>> = {},
): GenerateEstimateInput {
  const path = (key: EstimatePathKey, values: number[]) => ({
    summary: `${key} scope protects the stated deliverable.`,
    shootDays: 1,
    crewShape: `${values.length}-person retained crew`,
    lineItems: values.map((rate, index) => line(`${key} item ${index + 1}`, rate)),
    notIncluded: key === "minimum" ? ["Expanded coverage"] : [],
    whyTheseNumbers: `${key} scope covers the retained work.`,
    confidence: "high" as const,
  });
  return {
    title: "Budget Guard Fixture",
    projectType: "Test Production",
    market: "Dallas, TX",
    paths: {
      minimum: path("minimum", rates.minimum ?? [2500, 1500]),
      right: path("right", rates.right ?? [5000, 3000]),
      premium: path("premium", rates.premium ?? [6000, 4000]),
    },
    recommendedPath: "right",
    recommendationReason: "The Right path protects the core delivery plan.",
    priceMovers: ["An added shoot day changes crew and equipment scope."],
    warnings: ["Client approvals are due on the agreed review dates."],
    assumptions: ["The client provides one production-ready location."],
    terms: [
      "Estimate valid for 14 days.",
      "Fifty percent deposit to book, balance on delivery.",
      "Two revision rounds are included.",
    ],
  };
}

function hardBudget(amount: number): {
  budget: ClientBudget;
  briefText: string;
} {
  const quote = `Our budget is $${amount.toLocaleString("en-US")} and it is firm`;
  return {
    budget: { amount, kind: "hard_ceiling", quote },
    briefText: `Please produce the campaign. ${quote}.`,
  };
}

function softBudget(amount: number): {
  budget: ClientBudget;
  briefText: string;
} {
  const quote = `Our target budget is $${amount.toLocaleString("en-US")}`;
  return {
    budget: { amount, kind: "soft_target", quote },
    briefText: `Please produce the campaign. ${quote}.`,
  };
}

function unchangedProse(
  estimate: GenerateEstimateInput,
): RepairResult["prose"] {
  return { recommendationReason: estimate.recommendationReason };
}

async function runGuard(
  estimate: GenerateEstimateInput,
  options: {
    budget?: ClientBudget | null;
    briefText?: string;
    repairFn?: RepairCallback;
  } = {},
) {
  return enforceEstimateBudgetGuard({
    estimate,
    clientBudget: options.budget ?? null,
    briefText: options.briefText ?? "A production brief with no stated budget.",
    model: "test/model",
    routeLabel: "budget guard unit test",
    repairFn: options.repairFn,
  });
}

describe("enforceEstimateBudgetGuard", () => {
  test("returns a clean estimate by the same reference without calling repair", async () => {
    const estimate = buildEstimate();
    let repairCalls = 0;
    const result = await runGuard(estimate, {
      repairFn: async () => {
        repairCalls += 1;
        throw new Error("repair must not run");
      },
    });

    assert.equal(result.guard.verdict, "clean");
    assert.equal(result.estimate, estimate);
    assert.equal(repairCalls, 0);
    assert.deepEqual(result.guard.usage, {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    });
  });

  test("returns the original estimate untouched with verdict error when an internal computation throws", async () => {
    const estimate = buildEstimate();
    const malformed = {
      ...estimate,
      paths: {
        ...estimate.paths,
        right: {
          ...estimate.paths.right,
          lineItems: undefined,
        },
      },
    } as unknown as GenerateEstimateInput;
    let repairCalls = 0;

    const result = await runGuard(malformed, {
      repairFn: async () => {
        repairCalls += 1;
        throw new Error("repair must not run when the guard throws before gating");
      },
    });

    assert.equal(result.estimate, malformed);
    assert.equal(result.guard.verdict, "error");
    assert.ok(result.guard.violations[0]?.startsWith("guard_error:"));
    assert.equal(repairCalls, 0);
  });

  test("rejects an unverified extraction without mutating a clean estimate", async () => {
    const estimate = buildEstimate();
    const result = await runGuard(estimate, {
      budget: {
        amount: 9000,
        kind: "hard_ceiling",
        quote: "Our budget is $9,000 and it is firm",
      },
      briefText: "Please produce the campaign with the described scope.",
      repairFn: async () => {
        throw new Error("a rejected extraction must not trigger repair");
      },
    });

    assert.equal(result.guard.verdict, "clean");
    assert.equal(result.estimate, estimate);
    assert.equal(result.guard.clientBudget, null);
    assert.deepEqual(result.guard.violations, [
      "extraction_rejected: budget quote is not verbatim in the brief",
    ]);
  });

  test("repairs a hard ceiling by dropping scope without changing rates", async () => {
    const estimate = buildEstimate({
      right: [6000, 4000],
      premium: [7000, 2000],
    });
    const { budget, briefText } = hardBudget(9000);
    const originalRates = new Map(
      Object.values(estimate.paths).flatMap((path) =>
        path.lineItems.map((item) => [item.name, item.unitRate] as const),
      ),
    );
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async () => ({
        edits: [
          { op: "drop_item", path: "right", itemName: "right item 2" },
        ],
        prose: {
          recommendationReason: "The Right path protects the core delivery plan.",
        },
        usage: { inputTokens: 7, outputTokens: 3, totalTokens: 10 },
      }),
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.ok(result.guard.trueTotals.right <= 9000);
    assert.ok(result.guard.trueTotals.premium <= 9000);
    assert.ok(result.estimate.paths.right.notIncluded.includes("right item 2"));
    for (const path of Object.values(result.estimate.paths)) {
      for (const item of path.lineItems) {
        assert.equal(item.unitRate, originalRates.get(item.name));
      }
    }
  });

  test("substitutes real dollar totals into slotted repair prose before gating", async () => {
    const estimate = buildEstimate({
      right: [6000, 4000],
      premium: [7000, 2000],
    });
    const { budget, briefText } = hardBudget(9000);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async () => ({
        edits: [
          { op: "drop_item", path: "right", itemName: "right item 2" },
        ],
        prose: {
          recommendationReason:
            "The Right path lands at {{RIGHT_TOTAL}}, inside your {{BUDGET}} budget cap.",
        },
        usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8 },
      }),
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.doesNotMatch(result.estimate.recommendationReason, /\{\{/);
    assert.match(result.estimate.recommendationReason, /\$6,000/);
    assert.match(result.estimate.recommendationReason, /\$9,000/);
  });

  test("rejects a repair attempt that leaves an unresolved slot", async () => {
    const estimate = buildEstimate({
      right: [6000, 4000],
      premium: [7000, 2000],
    });
    const { budget, briefText } = hardBudget(9000);
    let calls = 0;
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async () => {
        calls += 1;
        return {
          edits: [
            { op: "drop_item", path: "right", itemName: "right item 2" },
          ],
          prose: {
            recommendationReason:
              "The Right path lands at {{NOT_A_REAL_SLOT}}, inside your {{BUDGET}} budget cap.",
          },
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        };
      },
    });

    assert.equal(calls, 2);
    assert.equal(result.guard.verdict, "fallback");
    assert.equal(result.guard.repairAttempts, 2);
  });

  test("flags a hard-ceiling breach on the right path even when the recommended minimum path fits", async () => {
    const estimate = {
      ...buildEstimate({
        minimum: [3000, 2000],
        right: [7000, 6000],
        premium: [8000, 7000],
      }),
      recommendedPath: "minimum" as const,
    };
    const { budget, briefText } = hardBudget(12000);
    const receivedViolations: string[] = [];
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async (input) => {
        receivedViolations.push(...input.violations);
        return {
          edits: [{ op: "drop_item", path: "right", itemName: "right item 2" }],
          prose: unchangedProse(input.estimate),
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        };
      },
    });

    assert.ok(
      receivedViolations.some((violation) =>
        violation.startsWith("hard_ceiling: right path totals"),
      ),
    );
    assert.notEqual(result.guard.verdict, "clean");
  });

  test("falls back to the most expensive fitting path after two failed repairs", async () => {
    const estimate = buildEstimate();
    const { budget, briefText } = hardBudget(8500);
    let repairCalls = 0;
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => {
        repairCalls += 1;
        return {
          edits: [],
          prose: unchangedProse(current),
          usage: { inputTokens: 2, outputTokens: 1, totalTokens: 3 },
        };
      },
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.equal(result.guard.repairAttempts, 2);
    assert.equal(repairCalls, 2);
    assert.equal(result.estimate.recommendedPath, "right");
    assert.match(result.estimate.recommendationReason, /\$5,000/);
    assert.match(result.estimate.recommendationReason, /\$8,500/);
    assert.ok(
      result.guard.violations.every(
        (violation) =>
          !violation.startsWith("hard_ceiling:") &&
          !violation.startsWith("claim_honesty:") &&
          !violation.startsWith("placeholder:"),
      ),
    );
  });

  test("recovers the live minimum-at-cap defect: scrubs the range placeholder, fixes the ladder, and recommends premium at the cap", async () => {
    const estimate = {
      ...buildEstimate({
        minimum: [7000, 2000],
        right: [8900],
        premium: [9000],
      }),
      priceMovers: [
        "Add a stylist day if talent needs additional wardrobe support (the range shown).",
      ],
    };
    const { budget, briefText } = hardBudget(9000);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.ok(result.guard.trueTotals.minimum < result.guard.trueTotals.right);
    assert.equal(result.estimate.recommendedPath, "premium");
    assert.match(result.estimate.recommendationReason, /Premium/);
    assert.match(result.estimate.recommendationReason, /\$9,000/);
    const allProse = [
      result.estimate.recommendationReason,
      ...result.estimate.priceMovers,
      ...Object.values(result.estimate.paths).flatMap((path) => [
        path.summary,
        path.whyTheseNumbers,
        ...path.notIncluded,
      ]),
    ]
      .join(" ")
      .toLowerCase();
    assert.ok(!allProse.includes("the range shown"));
  });

  test("fittingPaths tie-break ranks premium above right above minimum on an exact total tie", () => {
    const allTied = { minimum: 9000, right: 9000, premium: 9000 };
    assert.deepEqual(fittingPaths(allTied, null), ["premium", "right", "minimum"]);

    const partialTie = { minimum: 9000, right: 8000, premium: 9000 };
    assert.deepEqual(fittingPaths(partialTie, null), ["premium", "minimum", "right"]);
  });

  test("premium trim drops the smallest item that alone fits under the cap", async () => {
    const estimate = buildEstimate({
      minimum: [1500],
      right: [3500],
      premium: [5000, 3000, 1000],
    });
    const { budget, briefText } = hardBudget(6500);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    const premiumNames = result.estimate.paths.premium.lineItems.map(
      (item) => item.name,
    );
    assert.ok(premiumNames.includes("premium item 1"));
    assert.ok(premiumNames.includes("premium item 3"));
    assert.ok(!premiumNames.includes("premium item 2"));
    assert.ok(
      result.estimate.paths.premium.notIncluded.includes("premium item 2"),
    );
    assert.equal(result.guard.trueTotals.premium, 6000);
  });

  test("recovers a ladder inversion by trimming right toward premium without crossing minimum", async () => {
    const estimate = buildEstimate({
      minimum: [1000],
      right: [2000, 1500],
      premium: [3000, 2900],
    });
    const { budget, briefText } = hardBudget(3600);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.ok(result.guard.trueTotals.right <= result.guard.trueTotals.premium);
    assert.ok(result.guard.trueTotals.right > result.guard.trueTotals.minimum);
    assert.ok(
      result.guard.violations.every(
        (violation) => !violation.startsWith("ladder:"),
      ),
    );
  });

  test("fallback reason tail uses the recommended path's own summary instead of the generic clause", async () => {
    const estimate = buildEstimate({
      minimum: [1000],
      right: [2000],
      premium: [2500, 2400],
    });
    const { budget, briefText } = hardBudget(2700);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.match(result.estimate.recommendationReason, /and buys/);
    assert.doesNotMatch(
      result.estimate.recommendationReason,
      /and protects the core schedule and delivery requirements/,
    );
  });

  test("falls back to minimum with an honest gap when no path fits", async () => {
    const estimate = buildEstimate();
    const { budget, briefText } = hardBudget(3000);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.equal(result.estimate.recommendedPath, "minimum");
    assert.match(result.estimate.recommendationReason, /\$4,000/);
    assert.match(result.estimate.recommendationReason, /\$3,000/);
    assert.match(result.estimate.recommendationReason, /\$1,000/);
  });

  test("leaves a single premium line unchanged when it still exceeds a hard ceiling", async () => {
    const estimate = buildEstimate({
      minimum: [3000],
      right: [5000],
      premium: [15000],
    });
    const originalPremiumLine = structuredClone(
      estimate.paths.premium.lineItems[0],
    );
    const { budget, briefText } = hardBudget(6000);
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => ({
        edits: [],
        prose: unchangedProse(current),
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      }),
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.equal(
      result.estimate.paths.premium.lineItems[0].quantity,
      originalPremiumLine.quantity,
    );
    assert.equal(
      result.estimate.paths.premium.lineItems[0].days,
      originalPremiumLine.days,
    );
    assert.ok(
      result.guard.violations.some(
        (violation) =>
          violation.includes("premium") &&
          (violation.startsWith("hard_ceiling:") ||
            violation.startsWith("ladder:")),
      ),
    );
  });

  test("invokes prose repair for a false total claim", async () => {
    const estimate = {
      ...buildEstimate(),
      recommendationReason: "The Right path lands at $9,000.",
    };
    const { budget, briefText } = softBudget(9000);
    let receivedViolations: string[] = [];
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async (input) => {
        receivedViolations = input.violations;
        return {
          edits: [],
          prose: {
            recommendationReason: "The Right path totals $8,000 and protects delivery.",
          },
          usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 },
        };
      },
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.ok(
      receivedViolations.some((violation) =>
        violation.startsWith("claim_honesty:"),
      ),
    );
  });

  test("deterministically scrubs a false postfix path-total claim without calling repair", async () => {
    const estimate = buildEstimate();
    estimate.paths.right.summary = "Right, $10,000 total.";
    const result = await runGuard(estimate, {
      repairFn: async () => {
        throw new Error("repair must not run for deterministic prose scrubbing");
      },
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.equal(result.guard.repairAttempts, 0);
    assert.doesNotMatch(result.estimate.paths.right.summary, /\$10,000/);
    assert.match(result.estimate.paths.right.summary, /\$8,000/);
  });

  test("treats comes in under as an upper-bound claim", async () => {
    const target = softBudget(9000);
    const estimate = buildEstimate();
    estimate.recommendationReason =
      "The Right path comes in under the $9,000 budget target.";
    const result = await runGuard(estimate, {
      budget: target.budget,
      briefText: target.briefText,
      repairFn: async () => {
        throw new Error("an honest upper-bound claim must not trigger repair");
      },
    });

    assert.equal(result.guard.verdict, "clean");
  });

  test("does not treat ordinary is prose as a path-total claim", async () => {
    const estimate = buildEstimate({ minimum: [2500, 1500, 500] });
    estimate.assumptions = [
      "The location is client-provided with a $500 permit allowance.",
    ];
    const result = await runGuard(estimate, {
      repairFn: async () => {
        throw new Error("ordinary allowance prose must not trigger repair");
      },
    });

    assert.equal(result.guard.verdict, "clean");
  });

  test("deterministically scrubs an untraceable prose dollar that normalizes to the placeholder without calling repair", async () => {
    const estimate = {
      ...buildEstimate(),
      recommendationReason: "Reserve $1,234 for an undefined option.",
    };
    const result = await runGuard(estimate, {
      repairFn: async () => {
        throw new Error("repair must not run for deterministic prose scrubbing");
      },
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.equal(result.guard.repairAttempts, 0);
    assert.doesNotMatch(result.estimate.recommendationReason, /1,234/);
    assert.match(result.estimate.recommendationReason, /\$8,000/);
  });

  test("screens every known placeholder phrase, not just the amount shown", async () => {
    const estimate = {
      ...buildEstimate(),
      assumptions: [
        "Coverage assumes the applicable band for a standard shoot day.",
      ],
    };
    const result = await runGuard(estimate, {
      repairFn: async () => {
        throw new Error(
          "a no-budget placeholder-only violation must be scrubbed deterministically",
        );
      },
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.equal(result.guard.repairAttempts, 0);
    assert.ok(
      !result.estimate.assumptions.some((text) =>
        text.toLowerCase().includes("the applicable band"),
      ),
    );
  });

  test("rejects attempts to change a rate or add an item", async () => {
    const estimate = buildEstimate({ premium: [9000] });
    const original = structuredClone(estimate);
    const { budget, briefText } = hardBudget(8500);
    let calls = 0;
    const result = await runGuard(estimate, {
      budget,
      briefText,
      repairFn: async ({ estimate: current }) => {
        calls += 1;
        const invalidEdit =
          calls === 1
            ? { op: "set_unit_rate", path: "right", itemName: "right item 1", unitRate: 1 }
            : { op: "add_item", path: "premium", item: line("new item", 1) };
        return {
          edits: [invalidEdit],
          prose: unchangedProse(current),
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        } as unknown as RepairResult;
      },
    });

    assert.equal(result.guard.verdict, "fallback");
    assert.equal(result.guard.repairAttempts, 2);
    assert.equal(calls, 2);
    const returnedRates = new Map(
      Object.values(result.estimate.paths).flatMap((path) =>
        path.lineItems.map((item) => [item.name, item.unitRate] as const),
      ),
    );
    for (const path of Object.values(original.paths)) {
      for (const item of path.lineItems) {
        assert.equal(returnedRates.get(item.name), item.unitRate);
      }
    }
    assert.ok(
      Object.values(result.estimate.paths).every((path) =>
        path.lineItems.every((item) => item.name !== "new item"),
      ),
    );
  });

  test("repairs a premium inversion without a client budget", async () => {
    const estimate = buildEstimate({ premium: [7000] });
    let receivedLadderViolation = false;
    const result = await runGuard(estimate, {
      repairFn: async (input) => {
        receivedLadderViolation = input.violations.some((violation) =>
          violation.startsWith("ladder:"),
        );
        return {
          edits: [
            { op: "drop_item", path: "right", itemName: "right item 2" },
          ],
          prose: unchangedProse(input.estimate),
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        };
      },
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.equal(receivedLadderViolation, true);
    assert.ok(result.guard.trueTotals.premium >= result.guard.trueTotals.right);
  });

  test("allows an under-target recommendation and rejects an over-target one", async () => {
    const target = softBudget(10000);
    const under = buildEstimate({ right: [8200], premium: [9000] });
    const underResult = await runGuard(under, {
      budget: target.budget,
      briefText: target.briefText,
      repairFn: async () => {
        throw new Error("under-target estimate must not call repair");
      },
    });
    assert.equal(underResult.guard.verdict, "clean");

    const over = buildEstimate({ right: [14000], premium: [15000] });
    let sawSoftViolation = false;
    const overResult = await runGuard(over, {
      budget: target.budget,
      briefText: target.briefText,
      repairFn: async (input) => {
        sawSoftViolation = input.violations.some((violation) =>
          violation.startsWith("soft_target:"),
        );
        return {
          edits: [],
          prose: unchangedProse(input.estimate),
          usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        };
      },
    });
    assert.equal(sawSoftViolation, true);
    assert.equal(overResult.guard.verdict, "fallback");
  });

  test("adds fake repair usage to the guard report", async () => {
    const estimate = buildEstimate({ premium: [7000] });
    const result = await runGuard(estimate, {
      repairFn: async (input) => ({
        edits: [
          { op: "drop_item", path: "right", itemName: "right item 2" },
        ],
        prose: unchangedProse(input.estimate),
        usage: { inputTokens: 11, outputTokens: 5, totalTokens: 16 },
      }),
    });

    assert.equal(result.guard.verdict, "repaired");
    assert.deepEqual(result.guard.usage, {
      inputTokens: 11,
      outputTokens: 5,
      totalTokens: 16,
    });
    assert.deepEqual(result.guard.trueTotals, threePathGrandTotals(result.estimate));
  });
});
