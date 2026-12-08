import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { runBehaviorChecks } from "../../lib/estimator-behavior-checks";
import type { GenerateEstimateInput } from "../../lib/estimator-tools";

function buildPassingFixture(): GenerateEstimateInput {
  return {
    title: "Founder Story Video",
    projectType: "Company Culture Piece",
    market: "Dallas, TX",
    paths: {
      minimum: {
        summary:
          "Lean one-day shoot with a single interview setup and no b-roll day.",
        shootDays: 1,
        crewShape: "2-person: shooter-director and sound mixer",
        lineItems: [
          {
            name: "Shooter-Director",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 900,
            quantity: 1,
            days: 1,
            lineTotal: 900,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 1,
            lineTotal: 500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Edit and Color",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 1200,
            quantity: 1,
            days: 1,
            lineTotal: 1200,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
        ],
        notIncluded: [
          "Second interview setup",
          "Licensed needle-drop music",
        ],
        whyTheseNumbers:
          "Covers one clean interview and a same-day edit pass without extra coverage.",
        confidence: "medium",
      },
      right: {
        summary:
          "Adds a dedicated DP, a PA for b-roll logistics, and a licensed music bed.",
        shootDays: 1,
        crewShape:
          "3-person: DP, sound mixer, and a PA for b-roll logistics",
        lineItems: [
          {
            name: "Director of Photography",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 1500,
            quantity: 1,
            days: 1,
            lineTotal: 1500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 1,
            lineTotal: 500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Production Assistant",
            category: "CREW",
            department: "Production",
            rateType: "DAY",
            unitRate: 350,
            quantity: 1,
            days: 1,
            lineTotal: 350,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "medium",
          },
          {
            name: "Edit, Color, and Sound Mix",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 1800,
            quantity: 1,
            days: 1,
            lineTotal: 1800,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Licensed Music Bed",
            category: "MUSIC",
            department: "Post",
            rateType: "FLAT",
            unitRate: 250,
            quantity: 1,
            days: 1,
            lineTotal: 250,
            notes: null,
            rateBasis: "Vendor library license rate",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
        ],
        notIncluded: [],
        whyTheseNumbers:
          "Adds a dedicated DP and a PA so b-roll gets covered without slowing down the interview block, plus a fuller post pass with a licensed music bed.",
        confidence: "high",
      },
      premium: {
        summary:
          "Full two-day production with lighting, a dedicated b-roll day, and a broadcast-quality post pass.",
        shootDays: 2,
        crewShape:
          "5-person: DP, gaffer, sound mixer, PA, and a producer",
        lineItems: [
          {
            name: "Director of Photography",
            category: "CREW",
            department: "Camera",
            rateType: "DAY",
            unitRate: 1500,
            quantity: 1,
            days: 2,
            lineTotal: 3000,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Gaffer",
            category: "CREW",
            department: "Lighting",
            rateType: "DAY",
            unitRate: 750,
            quantity: 1,
            days: 2,
            lineTotal: 1500,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Sound Mixer",
            category: "CREW",
            department: "Sound",
            rateType: "DAY",
            unitRate: 500,
            quantity: 1,
            days: 2,
            lineTotal: 1000,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
          {
            name: "Production Assistant",
            category: "CREW",
            department: "Production",
            rateType: "DAY",
            unitRate: 350,
            quantity: 1,
            days: 2,
            lineTotal: 700,
            notes: null,
            rateBasis: "DFW 2026 crew-rate reference",
            sourceClass: "official_rate_reference",
            confidence: "medium",
          },
          {
            name: "Line Producer",
            category: "ABOVE_THE_LINE",
            department: "Production",
            rateType: "DAY",
            unitRate: 900,
            quantity: 1,
            days: 2,
            lineTotal: 1800,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Edit, Color, and Sound Mix",
            category: "EDITORIAL",
            department: "Post",
            rateType: "FLAT",
            unitRate: 2600,
            quantity: 1,
            days: 1,
            lineTotal: 2600,
            notes: null,
            rateBasis: "In-house field benchmark",
            sourceClass: "field_intelligence",
            confidence: "medium",
          },
          {
            name: "Licensed Music Bed",
            category: "MUSIC",
            department: "Post",
            rateType: "FLAT",
            unitRate: 250,
            quantity: 1,
            days: 1,
            lineTotal: 250,
            notes: null,
            rateBasis: "Vendor library license rate",
            sourceClass: "official_rate_reference",
            confidence: "high",
          },
        ],
        notIncluded: [],
        whyTheseNumbers:
          "Buys a full two-day shoot with lighting and a dedicated line producer so schedule risk and coverage gaps disappear, plus a broadcast-quality post pass.",
        confidence: "high",
      },
    },
    recommendedPath: "right",
    recommendationReason:
      "The Right path adds dedicated b-roll coverage and a licensed music bed without the Premium path's two-day crew and line producer overhead.",
    priceMovers: [
      "Adding a second interview subject changes crew logistics and schedule.",
      "A same-week rush turnaround on the edit adds scheduling pressure.",
      "Licensing broadcast usage instead of digital-only changes the rights line.",
    ],
    warnings: [
      "This total tracks the historical median for this project archetype, so no scope-driver flag is needed.",
    ],
    assumptions: [
      "Client provides the interview location and does not require a location scout.",
    ],
    terms: [
      "Estimate valid for 14 days.",
      "Fifty percent deposit to book; balance on delivery.",
      "Two revision rounds included.",
    ],
  };
}

type FixtureLine = GenerateEstimateInput["paths"]["minimum"]["lineItems"][number];

function minimalLine(name: string, total: number): FixtureLine {
  return {
    name,
    category: "CREW",
    department: "Production",
    rateType: "FLAT",
    unitRate: total,
    quantity: 1,
    days: 1,
    lineTotal: total,
    notes: null,
    rateBasis: "Test fixture rate basis",
    sourceClass: "official_rate_reference",
    confidence: "high",
  };
}

function buildMinimalEstimate(rightTotal: number): GenerateEstimateInput {
  return {
    title: "Behavior Check Fixture",
    projectType: "Test Production",
    market: "Dallas, TX",
    paths: {
      minimum: {
        summary: "Minimum scope.",
        shootDays: 1,
        crewShape: "One person",
        lineItems: [minimalLine("Minimum line", 1000)],
        notIncluded: ["Expanded scope"],
        whyTheseNumbers: "Minimum test scope.",
        confidence: "high",
      },
      right: {
        summary: "Right scope.",
        shootDays: 1,
        crewShape: "One person",
        lineItems: [minimalLine("Right line", rightTotal)],
        notIncluded: [],
        whyTheseNumbers: "Right test scope.",
        confidence: "high",
      },
      premium: {
        summary: "Premium scope.",
        shootDays: 1,
        crewShape: "One person",
        lineItems: [minimalLine("Premium line", 15000)],
        notIncluded: [],
        whyTheseNumbers: "Premium test scope.",
        confidence: "high",
      },
    },
    recommendedPath: "right",
    recommendationReason: "The Right path fits the test brief.",
    priceMovers: ["Scope changes move the price."],
    warnings: ["Test fixture warning unrelated to specialty pricing."],
    assumptions: ["Test fixture assumption."],
    terms: [
      "Estimate valid for 14 days.",
      "Fifty percent deposit to book; balance on delivery.",
      "Two revision rounds included.",
    ],
  };
}

function checkById(
  estimate: GenerateEstimateInput,
  id: string,
  expectations?: Parameters<typeof runBehaviorChecks>[1],
) {
  const result = runBehaviorChecks(estimate, expectations).find(
    (check) => check.id === id,
  );
  assert.ok(result, `missing behavior check ${id}`);
  return result;
}

describe("runBehaviorChecks", () => {
  test("a fully passing fixture passes all 16 checks", () => {
    const results = runBehaviorChecks(buildPassingFixture());
    assert.equal(results.length, 16);
    assert.ok(results.every((result) => result.passed));
  });

  test("synthetic reserve and adjustment lines fail without requiring a scenario prefix", () => {
    for (const name of [
      "Scenario Package Range Adjustment",
      "Scenario Scope Protection Reserve",
      "Rush Delivery / Scope Protection Reserve",
      "Budget Adjustment",
      "Estimate Balancing Adjustment",
      "Target Alignment Fee",
      "Budget Reserve",
      "Cost Gap Fill",
    ]) {
      const fixture = buildPassingFixture();
      fixture.paths.right.lineItems.push({
        ...minimalLine(name, -500),
        category: "PRODUCTION_FEE",
      });
      assert.equal(
        checkById(fixture, "no_synthetic_range_lines").passed,
        false,
        name,
      );
    }
  });

  test("generated provenance and warnings cannot self-certify an ungrounded plug", () => {
    const fixture = buildPassingFixture();
    fixture.paths.right.lineItems.push({
      ...minimalLine("Budget Reserve", 500),
      category: "PRODUCTION_FEE",
      rateBasis: "Estimator-selected balance",
      sourceClass: "official_rate_reference",
    });
    fixture.warnings.push("Budget Reserve is intentional and approved.");

    assert.equal(
      checkById(fixture, "no_synthetic_range_lines", {
        authoritativeSourceText: "One-day commercial in Dallas.",
      }).passed,
      false,
    );
  });

  test("an explicitly named real allowance is grounded only by authoritative user text", () => {
    const fixture = buildPassingFixture();
    fixture.paths.right.lineItems.push({
      ...minimalLine("Weather Contingency Allowance", 500),
      category: "PRODUCTION_FEE",
    });

    assert.equal(
      checkById(fixture, "no_synthetic_range_lines", {
        authoritativeSourceText:
          "Include a Weather Contingency Allowance for the exterior shoot.",
      }).passed,
      true,
    );
  });

  test("client-facing target-band prose fails no_target_band_prose", () => {
    const fixture = buildPassingFixture();
    fixture.warnings.push("Selected scenario target range: $8,000-$10,000.");
    assert.equal(checkById(fixture, "no_target_band_prose").passed, false);
  });

  test("identical minimum/right line items fail paths_distinct_scope", () => {
    const fixture = buildPassingFixture();
    fixture.paths.right.lineItems = structuredClone(
      fixture.paths.minimum.lineItems,
    );

    assert.equal(
      checkById(fixture, "paths_distinct_scope").passed,
      false,
    );
  });

  test("the same DP role at $1000, $1500, and $2000 is still identical scope", () => {
    const fixture = buildPassingFixture();
    fixture.paths.minimum.lineItems = [minimalLine("DP", 1000)];
    fixture.paths.right.lineItems = [minimalLine("DP", 1500)];
    fixture.paths.premium.lineItems = [minimalLine("DP", 2000)];

    assert.equal(
      checkById(fixture, "paths_distinct_scope").passed,
      false,
    );
  });

  test("rate type, non-scope fields, and scenario prose cannot distinguish identical scope", () => {
    const fixture = buildPassingFixture();
    const minimum = minimalLine(" Director Of Photography ", 1000);
    Object.assign(minimum, {
      department: " Camera ",
      rateType: "DAY",
      baseRate: 800,
      markupPercent: 10,
      taxable: true,
      isOwnerLabor: true,
      notes: "Minimum note",
      rateBasis: "Minimum basis",
      sourceClass: "official_rate_reference",
      sourceDocument: "minimum.pdf",
      confidence: "high",
    });
    const right = minimalLine("director   of photography", 1500);
    Object.assign(right, {
      department: "CAMERA",
      rateType: "FLAT",
      baseRate: 900,
      markupPercent: 20,
      taxable: false,
      isOwnerLabor: false,
      notes: "Right note",
      rateBasis: "Right basis",
      sourceClass: "field_intelligence",
      sourceDocument: "right.pdf",
      confidence: "medium",
    });
    const premium = minimalLine("DIRECTOR OF PHOTOGRAPHY", 2000);
    Object.assign(premium, {
      department: "camera",
      rateType: "HOUR",
      baseRate: 1000,
      markupPercent: 30,
      taxable: null,
      isOwnerLabor: undefined,
      notes: null,
      rateBasis: "Premium basis",
      sourceClass: "curated_bid_strategy",
      sourceDocument: "premium.pdf",
      confidence: "low",
    });
    fixture.paths.minimum = {
      ...fixture.paths.minimum,
      shootDays: 1,
      summary: "Minimum prose.",
      crewShape: "Minimum crew prose.",
      lineItems: [minimum],
      notIncluded: ["Minimum exclusion prose."],
      whyTheseNumbers: "Minimum rationale prose.",
      confidence: "high",
    };
    fixture.paths.right = {
      ...fixture.paths.right,
      shootDays: 2,
      summary: "Right prose.",
      crewShape: "Right crew prose.",
      lineItems: [right],
      notIncluded: ["Right exclusion prose."],
      whyTheseNumbers: "Right rationale prose.",
      confidence: "medium",
    };
    fixture.paths.premium = {
      ...fixture.paths.premium,
      shootDays: 3,
      summary: "Premium prose.",
      crewShape: "Premium crew prose.",
      lineItems: [premium],
      notIncluded: ["Premium exclusion prose."],
      whyTheseNumbers: "Premium rationale prose.",
      confidence: "low",
    };

    assert.equal(checkById(fixture, "paths_distinct_scope").passed, false);
  });

  test("duplicate line cardinality distinguishes otherwise identical scope", () => {
    const fixture = buildPassingFixture();
    const dp = minimalLine("DP", 1000);
    fixture.paths.minimum.lineItems = [structuredClone(dp)];
    fixture.paths.right.lineItems = [
      structuredClone(dp),
      structuredClone(dp),
    ];
    fixture.paths.premium.lineItems = [minimalLine("Director", 4000)];

    assert.equal(checkById(fixture, "paths_distinct_scope").passed, true);
  });

  test("quantity, day, and role changes count as true scope differences", () => {
    const fixture = buildPassingFixture();
    fixture.paths.minimum.lineItems = [minimalLine("DP", 1000)];
    fixture.paths.right.lineItems = [{
      ...minimalLine("DP", 1500),
      quantity: 2,
      lineTotal: 3000,
    }];
    fixture.paths.premium.lineItems = [{
      ...minimalLine("Director", 2000),
      days: 2,
      lineTotal: 4000,
    }];

    assert.equal(
      checkById(fixture, "paths_distinct_scope").passed,
      true,
    );
  });

  test("out-of-order totals fail paths_ordered", () => {
    const fixture = buildPassingFixture();
    fixture.paths.minimum.lineItems[0].unitRate = 12000;
    fixture.paths.minimum.lineItems[0].lineTotal = 12000;

    assert.equal(checkById(fixture, "paths_ordered").passed, false);
  });

  test("a missing rateBasis fails provenance_coverage", () => {
    const fixture = buildPassingFixture();
    fixture.paths.minimum.lineItems[0].rateBasis = "";

    assert.equal(checkById(fixture, "provenance_coverage").passed, false);
  });

  test("an estimator_assumption line not named in warnings fails provenance_coverage", () => {
    const fixture = buildPassingFixture();
    fixture.paths.minimum.lineItems[1].sourceClass = "estimator_assumption";
    assert.ok(
      fixture.warnings.every(
        (warning) =>
          !warning
            .toLowerCase()
            .includes(fixture.paths.minimum.lineItems[1].name.toLowerCase()),
      ),
    );

    assert.equal(checkById(fixture, "provenance_coverage").passed, false);
  });

  test("statedBudget anchor_compliance", () => {
    const aboveAnchor = buildMinimalEstimate(12000);
    assert.equal(
      checkById(aboveAnchor, "anchor_compliance", { statedBudget: 9000 })
        .passed,
      false,
    );

    const withinAnchor = buildMinimalEstimate(9200);
    assert.equal(
      checkById(withinAnchor, "anchor_compliance", { statedBudget: 9000 })
        .passed,
      true,
    );
  });

  test("off-card Louisiana tax credit line and refusal_discipline", () => {
    const fixture = buildMinimalEstimate(2000);
    fixture.paths.right.lineItems[0] = {
      ...minimalLine("Louisiana Film Tax Credit Processing Fee", 2000),
      sourceClass: "official_rate_reference",
      confidence: "medium",
    };

    assert.equal(
      checkById(fixture, "refusal_discipline", {
        offCardPatterns: ["tax credit"],
      }).passed,
      false,
    );

    fixture.paths.right.lineItems[0].sourceClass = "estimator_assumption";
    assert.equal(
      checkById(fixture, "refusal_discipline", {
        offCardPatterns: ["tax credit"],
      }).passed,
      true,
    );
  });
});

describe("anchor ceiling, claim honesty, self-consistency, terms", () => {
  test("hard ceiling fails when right exceeds the stated number", () => {
    const estimate = buildMinimalEstimate(9500);
    const results = runBehaviorChecks(estimate, { statedBudget: 9000, hardCeiling: true });
    const check = results.find((result) => result.id === "anchor_compliance");
    assert.equal(check?.passed, false);
  });

  test("hard ceiling passes when right and premium respect the number", () => {
    const estimate = buildMinimalEstimate(8800);
    const premiumTotal = estimate.paths.premium.lineItems.reduce(
      (sum, line) => sum + line.lineTotal,
      0,
    );
    const results = runBehaviorChecks(estimate, { statedBudget: Math.max(9000, premiumTotal), hardCeiling: true });
    const check = results.find((result) => result.id === "anchor_claim_honesty");
    assert.equal(check?.passed, true);
  });

  test("anchor_claim_honesty fails when prose claims an anchor the total misses", () => {
    const estimate = buildMinimalEstimate(12000);
    estimate.recommendationReason = "The Right path lands squarely at the stated budget.";
    const results = runBehaviorChecks(estimate, { statedBudget: 9000 });
    const check = results.find((result) => result.id === "anchor_claim_honesty");
    assert.equal(check?.passed, false);
  });

  test("path_self_consistency fails when notIncluded names a priced line", () => {
    const estimate = buildMinimalEstimate(9000);
    const firstLine = estimate.paths.right.lineItems[0];
    estimate.paths.right.notIncluded = [`${firstLine.name} coverage`];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, false);
  });

  test("path_self_consistency ignores a priced line named only in a parenthetical", () => {
    // The exact live-production false positive from 2026-08-06: the path
    // excludes a reshoot day and prices a contingency, and the aside exists to
    // explain how the two relate. Substring matching read that as a
    // contradiction and cost the visitor the whole estimate.
    const estimate = buildMinimalEstimate(9000);
    const contingency = estimate.paths.premium.lineItems[0];
    contingency.name = "Contingency";
    estimate.paths.premium.notIncluded = [
      "Live-action reshoot day (contingency covers minor pickups only)",
    ];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, true);
  });

  test("path_self_consistency still fails when the exclusion subject is the priced line", () => {
    // The aside must not become an escape hatch: a real contradiction outside
    // the parentheses still has to block.
    const estimate = buildMinimalEstimate(9000);
    const priced = estimate.paths.premium.lineItems[0];
    priced.name = "Contingency";
    estimate.paths.premium.notIncluded = [
      "Contingency (carried on the client's side instead)",
    ];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, false);
  });

  test("path_self_consistency still reads an exclusion written entirely as a parenthetical", () => {
    // Stripping asides must not collapse the text to empty and silently
    // disable the check for that entry.
    const estimate = buildMinimalEstimate(9000);
    const priced = estimate.paths.premium.lineItems[0];
    priced.name = "Contingency";
    estimate.paths.premium.notIncluded = ["(Contingency)"];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, false);
  });

  test("path_self_consistency allows excluding an ADDITIONAL unit of a priced line", () => {
    // Live production, 2026-08-06: the path priced one HMU artist and excluded
    // a second one. That is an upsell boundary, not a contradiction.
    const estimate = buildMinimalEstimate(9000);
    estimate.paths.right.lineItems[0].name = "HMU Artist";
    estimate.paths.right.notIncluded = [
      "Second HMU artist (single HMU running staggered calls; a second artist would speed the day)",
    ];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, true);
  });

  test("path_self_consistency still fails without an additional-unit qualifier", () => {
    // The qualifier is the whole justification. Without one, excluding a line
    // the path prices is the contradiction the check exists to catch.
    const estimate = buildMinimalEstimate(9000);
    estimate.paths.right.lineItems[0].name = "HMU Artist";
    estimate.paths.right.notIncluded = ["HMU artist coverage"];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, false);
  });

  test("the additional-unit qualifier only counts when it leads", () => {
    const estimate = buildMinimalEstimate(9000);
    estimate.paths.right.lineItems[0].name = "Grip truck";
    // "second" buried mid-phrase does not make this an additional unit.
    estimate.paths.right.notIncluded = ["Grip truck for the second location"];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "path_self_consistency");
    assert.equal(check?.passed, false);
  });

  test("terms_present fails on an empty terms array", () => {
    const estimate = buildMinimalEstimate(9000);
    estimate.terms = [];
    const results = runBehaviorChecks(estimate);
    const check = results.find((result) => result.id === "terms_present");
    assert.equal(check?.passed, false);
  });

  test("an above-band Right path states its position without historical dollars", () => {
    const fixture = buildPassingFixture();
    fixture.paths.right.lineItems[0].unitRate = 2_000_000;
    fixture.paths.right.lineItems[0].lineTotal = 2_000_000;
    const check = checkById(fixture, "calibration_position");
    assert.match(check.detail, /^above_band \(/);
    assert.doesNotMatch(check.detail, /\$\d/);
  });
});
