import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  EstimateIntegrityError,
  finalizeEstimateIntegrity,
} from "../../lib/estimate-integrity";
import type { GenerateEstimateInput } from "../../lib/estimator-tools";
import type { BudgetGuardReport } from "../../lib/estimator-budget-guard";

function line(name: string, unitRate: number) {
  return {
    name,
    category: "CREW" as const,
    department: "Camera",
    rateType: "FLAT" as const,
    unitRate,
    quantity: 1,
    days: 1,
    lineTotal: unitRate + 99,
    notes: null,
    baseRate: unitRate,
    isOwnerLabor: false,
    rateBasis: "Test rate card",
    sourceClass: "official_rate_reference",
    confidence: "high" as const,
  };
}

function estimate(): GenerateEstimateInput {
  return {
    title: "Integrity fixture",
    projectType: "Commercial",
    market: "Dallas, TX",
    paths: {
      minimum: { summary: "Lean scope.", shootDays: 1, crewShape: "One person", lineItems: [line("Minimum camera", 1000)], notIncluded: ["Second day"], whyTheseNumbers: "Lean scope.", confidence: "high" },
      right: { summary: "Recommended scope.", shootDays: 1, crewShape: "Two people", lineItems: [line("Right camera", 2000)], notIncluded: [], whyTheseNumbers: "Recommended scope.", confidence: "high" },
      premium: { summary: "Expanded scope.", shootDays: 2, crewShape: "Three people", lineItems: [line("Premium camera", 3000)], notIncluded: [], whyTheseNumbers: "Expanded scope.", confidence: "high" },
    },
    recommendedPath: "right",
    recommendationReason: "The Right path matches the brief.",
    priceMovers: ["Shoot days"],
    warnings: [],
    assumptions: ["Client supplies location."],
    terms: ["Valid for 14 days.", "Fifty percent deposit.", "Two revisions included."],
  };
}

describe("finalizeEstimateIntegrity", () => {
  test("is the one server authority for line math and reviewed diagnostics", () => {
    const finalized = finalizeEstimateIntegrity({
      estimate: estimate(),
      authoritativeSourceText: "One-day commercial in Dallas.",
      workingSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
    });

    assert.equal(finalized.paths.minimum.lineItems[0].lineTotal, 1000);
    assert.equal(finalized.paths.right.lineItems[0].lineTotal, 2000);
    assert.equal(finalized.integrity.schemaVersion, "estimate-integrity.v1");
    assert.equal(finalized.integrity.status, "reviewed");
    assert.equal(finalized.integrity.finalizer, "finalizeEstimateIntegrity");
  });

  test("re-states the guard's total sentence when finalization moves the total", () => {
    // Benchmark, 2026-09-23: the guard wrote "The Right path totals $40,700"
    // and finalization then settled the path at $41,000, so the estimate was
    // refused for a claim our own template made. The fixture's right line
    // carries a stale lineTotal (2099) that the finalizer recomputes to 2000.
    const fixture = estimate();
    fixture.recommendationReason =
      "The Right path totals $1,700, leaves $300 below your $2,000 budget target, and buys recommended scope.";
    fixture.paths.minimum.whyTheseNumbers =
      "The Minimum path totals the amount shown, leaves $1,272 below your $2,000 budget target, and buys lean scope.";
    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "Commercial in Dallas. Our budget is around $2,000.",
      routeLabel: "test",
      budgetGuard: {
        verdict: "pass",
        violations: [],
        repairAttempts: 0,
        trueTotals: { minimum: 1000, right: 1700, premium: 3000 },
        clientBudget: { amount: 2000, kind: "soft_target", quote: "Our budget is around $2,000." },
      } as unknown as BudgetGuardReport,
    });
    assert.equal(
      finalized.recommendationReason,
      "The Right path totals $2,000, matches your $2,000 budget target, and buys recommended scope.",
    );
    assert.equal(
      finalized.paths.minimum.whyTheseNumbers,
      "The Minimum path totals $1,000, leaves $1,000 below your $2,000 budget target, and buys lean scope.",
    );
  });

  test("a guard placeholder finding is judged on the finished estimate", () => {
    // Benchmark, 2026-09-23: the guard flagged "the amount shown" in a stale
    // total sentence, finalization re-stated that sentence with the real
    // total, and the stale finding still refused the estimate.
    const report = (violations: string[]) =>
      ({
        verdict: "fallback",
        violations,
        repairAttempts: 2,
        trueTotals: { minimum: 1000, right: 1700, premium: 3000 },
        clientBudget: { amount: 2000, kind: "soft_target", quote: "Our budget is around $2,000." },
      }) as unknown as BudgetGuardReport;
    const stale = estimate();
    stale.paths.premium.whyTheseNumbers =
      "The Premium path totals the amount shown, carries a budget overage of $900 against your $2,000 budget target, and buys full scope.";
    const finalized = finalizeEstimateIntegrity({
      estimate: stale,
      authoritativeSourceText: "Commercial in Dallas. Our budget is around $2,000.",
      routeLabel: "test",
      budgetGuard: report([
        'placeholder: paths.premium.whyTheseNumbers contains "the amount shown"',
      ]),
    });
    assert.doesNotMatch(finalized.paths.premium.whyTheseNumbers, /the amount shown/);

    const real = estimate();
    real.paths.premium.whyTheseNumbers = "Premium adds $7,777 of extra coverage.";
    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: real,
        authoritativeSourceText: "Commercial in Dallas. Our budget is around $2,000.",
        routeLabel: "test",
        budgetGuard: report([]),
      }),
      /budget_guard: placeholder: paths\.premium\.whyTheseNumbers/,
    );
  });

  test("model prose making a wrong total claim is still refused", () => {
    // Only the guard's exact template is re-stated. A sentence the model wrote
    // in its own words is not ours to correct. $3,000 is a real computed
    // value (the premium total), so money normalization keeps it and the
    // honesty check sees Right claiming the wrong path's total.
    const fixture = estimate();
    fixture.recommendationReason = "Right comes in at $3,000 for the brief.";
    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: fixture,
        authoritativeSourceText: "Commercial in Dallas. Our budget is around $2,000.",
        routeLabel: "test",
        budgetGuard: {
          verdict: "pass",
          violations: [],
          repairAttempts: 0,
          trueTotals: { minimum: 1000, right: 2000, premium: 3000 },
          clientBudget: { amount: 2000, kind: "soft_target", quote: "Our budget is around $2,000." },
        } as unknown as BudgetGuardReport,
      }),
      EstimateIntegrityError,
    );
  });

  test("an exclusion that names a priced line as its boundary is not a contradiction", () => {
    const fixture = estimate();
    fixture.paths.right.notIncluded = ["Extra deliverables beyond the Right camera package"];
    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
    });
    assert.equal(finalized.integrity.status, "reviewed");
    fixture.paths.right.notIncluded = ["Right camera"];
    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: fixture,
        authoritativeSourceText: "One-day commercial in Dallas.",
        routeLabel: "test",
      }),
      EstimateIntegrityError,
    );
  });

  test("blocks unresolved provenance instead of labeling it client-ready", () => {
    const fixture = estimate();
    fixture.paths.right.lineItems[0].rateBasis = "";
    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: fixture,
        authoritativeSourceText: "One-day commercial in Dallas.",
        routeLabel: "test",
      }),
      EstimateIntegrityError,
    );
  });

  test("the public estimator labels unresolved provenance instead of blocking", () => {
    // Same fixture as the test above, opposite surface. On the producer surface
    // a blank rateBasis must stop the estimate; on the public estimator there is
    // no rate card to match and no producer to resolve it, so blocking only
    // costs the visitor the estimate. See ProvenancePolicy.
    const fixture = estimate();
    fixture.paths.right.lineItems[0].rateBasis = "";

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
      reviewSurface: "self_serve",
    });

    const labeled = finalized.paths.right.lineItems[0];
    assert.equal(labeled.sourceClass, "estimator_assumption");
    assert.equal(labeled.confidence, "low");
    assert.equal(finalized.integrity.status, "reviewed");
    assert.equal(finalized.integrity.blockingReasons.length, 0);
    // Labeling without disclosure would be the laundering the guard exists to
    // stop, so the line has to be named in client-facing warnings.
    assert.ok(
      finalized.warnings.some((warning) =>
        warning.includes(labeled.name),
      ),
      "the assumption line must be named in warnings",
    );
  });

  test("the app estimator labels unresolved provenance on the producer surface", () => {
    // Live 2026-09-23: the example brief on /app/estimator died on one
    // unlabelled "Location fee (CEO office)" line. The app route passes
    // unsourcedLines "label"; the producer surface still blocks by default.
    const fixture = estimate();
    fixture.paths.right.lineItems[0].rateBasis = "";

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
      unsourcedLines: "label",
    });

    const labeled = finalized.paths.right.lineItems[0];
    assert.equal(labeled.sourceClass, "estimator_assumption");
    assert.equal(finalized.integrity.blockingReasons.length, 0);
    assert.ok(finalized.warnings.some((warning) => warning.includes(labeled.name)));
  });

  test("the app estimator route opts into labelling unsourced lines", () => {
    const route = readFileSync("app/api/app/estimates/ai/route.ts", "utf8");
    assert.match(route, /unsourcedLines: "label"/);
    // A self-repaired guardrail must not discard an app estimate either.
    assert.match(route, /reviewSurface: "self_serve"/);
  });

  test("labeling never invents a source", () => {
    const fixture = estimate();
    fixture.paths.right.lineItems[0].rateBasis = "";

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
      reviewSurface: "self_serve",
    });

    // The written basis must say the line is unsourced, not name a rate table
    // that was never consulted.
    assert.match(
      finalized.paths.right.lineItems[0].rateBasis ?? "",
      /assumption/i,
    );
    assert.equal(finalized.integrity.provenance.assumptionLineCount, 1);
  });

  /**
   * The guardrail split. `inferred_named_owner_labor` repairs the estimate and
   * discloses the repair before it flags, so on a self-serve estimate there is
   * nothing left for a reviewer to do. A guardrail that only DETECTS still
   * blocks everywhere, because the total stays wrong until a human fixes it.
   *
   * This ran live on 2026-08-06: two of two public briefs died on this exact
   * violation after the provenance fix landed.
   */
  test("a self-repairing guardrail does not block a self-serve estimate", () => {
    const fixture = estimate();
    // Name-only principal inference: the guardrail clears isOwnerLabor, strips
    // the name, and warns, all before recording the violation.
    fixture.paths.minimum.lineItems[0].name = "Joey (owner/operator) camera day";
    fixture.paths.minimum.lineItems[0].isOwnerLabor = true;

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
      reviewSurface: "self_serve",
    });

    assert.equal(finalized.integrity.blockingReasons.length, 0);
    // Relaxing the block must not relax the repair or the disclosure.
    assert.equal(finalized.paths.minimum.lineItems[0].isOwnerLabor, false);
    assert.ok(
      finalized.warnings.some((warning) =>
        warning.includes("inferred principal labor"),
      ),
      "the repair must still be disclosed to the visitor",
    );
  });

  test("the same guardrail still blocks the producer surface", () => {
    const fixture = estimate();
    fixture.paths.minimum.lineItems[0].name = "Joey (owner/operator) camera day";
    fixture.paths.minimum.lineItems[0].isOwnerLabor = true;

    assert.throws(
      () =>
        finalizeEstimateIntegrity({
          estimate: fixture,
          authoritativeSourceText: "One-day commercial in Dallas.",
          routeLabel: "test",
        }),
      EstimateIntegrityError,
    );
  });

  test("only self-repairing guardrails are exempt on a self-serve estimate", () => {
    // A guardrail that detects without fixing leaves the total wrong, so it has
    // to block on every surface. If this list ever grows silently, a wrong
    // number reaches a visitor.
    const source = readFileSync(
      join(process.cwd(), "lib/estimate-integrity.ts"),
      "utf8",
    );
    const declaration = source.match(
      /SELF_REPAIRING_GUARDRAILS = new Set\(\[([^\]]*)\]\)/,
    );
    assert.ok(declaration, "SELF_REPAIRING_GUARDRAILS must stay greppable");
    const ids = [...declaration[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids, ["inferred_named_owner_labor"]);
  });

  test("scrubs reserve and adjustment plugs even when their names omit scenario", () => {
    const fixture = estimate();
    const syntheticNames = [
      "Scenario Package Range Adjustment",
      "Scenario Scope Protection Reserve",
      "Rush Delivery / Scope Protection Reserve",
      "Budget Adjustment",
      "Estimate Balancing Adjustment",
      "Target Alignment Fee",
      "Budget Reserve",
      "Cost Gap Fill",
    ];
    fixture.paths.minimum.lineItems.push(
      ...syntheticNames.map((name) => line(name, 100)),
    );
    fixture.warnings.push(
      "Budget Reserve uses an official rate source and is approved by the estimator.",
    );

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "One-day commercial in Dallas.",
      routeLabel: "test",
    });

    assert.equal(
      finalized.integrity.removedSyntheticLineCount,
      syntheticNames.length,
    );
    assert.deepEqual(
      finalized.paths.minimum.lineItems.map((item) => item.name),
      ["Minimum camera"],
    );
  });

  test("preserves an explicitly sourced real allowance named by the user", () => {
    const fixture = estimate();
    fixture.paths.minimum.lineItems.push(
      line("Weather Contingency Allowance", 500),
    );

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText:
        "Include a Weather Contingency Allowance for the exterior shoot.",
      routeLabel: "test",
    });

    assert.equal(finalized.integrity.removedSyntheticLineCount, 0);
    assert.ok(
      finalized.paths.minimum.lineItems.some(
        (item) => item.name === "Weather Contingency Allowance",
      ),
    );
  });

  test("blocks the same DP scope priced at $1000, $1500, and $2000", () => {
    const fixture = estimate();
    fixture.paths.minimum.lineItems = [line("DP", 1000)];
    fixture.paths.right.lineItems = [line("DP", 1500)];
    fixture.paths.premium.lineItems = [line("DP", 2000)];

    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: fixture,
        authoritativeSourceText: "One-day commercial in Dallas.",
        routeLabel: "test",
      }),
      EstimateIntegrityError,
    );
  });

  test("name-only principal inference requires review instead of silently clearing owner labor", () => {
    const fixture = estimate();
    fixture.paths.minimum.lineItems[0].isOwnerLabor = true;

    const finalized = finalizeEstimateIntegrity({
      estimate: fixture,
      authoritativeSourceText: "Taylor covers camera.",
      routeLabel: "test",
      enforcePublishable: false,
    });

    assert.equal(finalized.integrity.status, "review_required");
    assert.ok(
      finalized.integrity.guardrails.minimum.violations.some(
        (violation) =>
          violation.id === "inferred_named_owner_labor" &&
          violation.severity === "review_required",
      ),
    );
    assert.throws(
      () => finalizeEstimateIntegrity({
        estimate: fixture,
        authoritativeSourceText: "Taylor covers camera.",
        routeLabel: "test",
      }),
      EstimateIntegrityError,
    );
  });

  test("integrity source preserves every user message in chronological order", async () => {
    const estimatorModule = await import("../../lib/estimator-generate");
    const buildSource = (estimatorModule as unknown as {
      estimatorAuthoritativeSourceText?: (messages: unknown[]) => string;
    }).estimatorAuthoritativeSourceText;
    assert.equal(typeof buildSource, "function");

    const source = buildSource!([
      { role: "user", content: [{ type: "text", text: "Original brief" }] },
      { role: "assistant", content: "Which market?" },
      { role: "user", content: [{ type: "text", text: "Dallas clarification" }] },
    ]);
    assert.equal(source, "Original brief\n\nDallas clarification");
  });

  test("required estimator side effects propagate failure while best-effort effects do not", async () => {
    const estimatorModule = await import("../../lib/estimator-generate");
    const runSideEffect = (estimatorModule as unknown as {
      runEstimatorSideEffect?: (args: {
        policy: "required" | "best_effort";
        routeLabel: string;
        effect: () => Promise<void>;
      }) => Promise<void>;
    }).runEstimatorSideEffect;
    assert.equal(typeof runSideEffect, "function");

    await assert.rejects(
      () => runSideEffect!({
        policy: "required",
        routeLabel: "test",
        effect: async () => { throw new Error("save failed"); },
      }),
      /save failed/,
    );
    await assert.doesNotReject(() => runSideEffect!({
      policy: "best_effort",
      routeLabel: "test",
      effect: async () => { throw new Error("analytics failed"); },
    }));
  });
});
