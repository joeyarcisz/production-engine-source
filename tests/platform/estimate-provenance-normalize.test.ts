import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  ASSUMPTION_RATE_BASIS,
  ASSUMPTION_SOURCE_CLASS,
  normalizeLineProvenance,
} from "../../lib/estimate-provenance-normalize";
import type { ScenarioEstimateRangeLineItem } from "../../lib/scenario-estimate-reconciliation";

function line(
  overrides: Partial<ScenarioEstimateRangeLineItem> & { name: string },
): ScenarioEstimateRangeLineItem {
  return {
    category: "CREW",
    department: "Production",
    rateType: "DAY",
    unitRate: 500,
    quantity: 1,
    days: 1,
    lineTotal: 500,
    notes: null,
    ...overrides,
  } as ScenarioEstimateRangeLineItem;
}

/**
 * The live failure this module exists for. Two consecutive public runs on
 * 2026-08-06 died on wardrobe/props allowance lines the model priced but never
 * labelled, and the visitor got an HTTP 500.
 */
describe("normalizeLineProvenance", () => {
  test("labels a line the model left unsourced and discloses it", () => {
    const lines = [line({ name: "Wardrobe / props allowance" })];

    const result = normalizeLineProvenance(lines, []);

    assert.equal(lines[0].rateBasis, ASSUMPTION_RATE_BASIS);
    assert.equal(lines[0].sourceClass, ASSUMPTION_SOURCE_CLASS);
    assert.equal(lines[0].confidence, "low");
    assert.deepEqual(result.labelledLineNames, ["Wardrobe / props allowance"]);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /Wardrobe \/ props allowance/);
  });

  test("does not let a stated sourceClass survive without a basis", () => {
    // The dangerous direction: a line claiming an official rate reference with
    // nothing behind it. Losing the claim is correct; keeping it is the
    // confident-fake-pricing failure the guard exists to stop.
    const lines = [
      line({ name: "Underwater housing", sourceClass: "official_rate_reference" }),
    ];

    normalizeLineProvenance(lines, []);

    assert.equal(lines[0].sourceClass, ASSUMPTION_SOURCE_CLASS);
    assert.equal(lines[0].rateBasis, ASSUMPTION_RATE_BASIS);
  });

  test("leaves a fully sourced line untouched and unflagged", () => {
    const lines = [
      line({
        name: "Shooter-Director",
        rateBasis: "DFW 2026 crew-rate reference",
        sourceClass: "official_rate_reference",
        confidence: "high",
      }),
    ];

    const result = normalizeLineProvenance(lines, []);

    assert.equal(lines[0].rateBasis, "DFW 2026 crew-rate reference");
    assert.equal(lines[0].sourceClass, "official_rate_reference");
    assert.equal(lines[0].confidence, "high");
    assert.deepEqual(result.labelledLineNames, []);
    assert.deepEqual(result.warnings, []);
  });

  test("flags an assumption the model declared but never warned about", () => {
    // The second half of provenance_coverage: correctly labelled, undisclosed.
    const lines = [
      line({
        name: "Specialty rigging",
        rateBasis: "Vendor ballpark",
        sourceClass: ASSUMPTION_SOURCE_CLASS,
        confidence: "low",
      }),
    ];

    const result = normalizeLineProvenance(lines, []);

    assert.deepEqual(result.labelledLineNames, []);
    assert.deepEqual(result.flaggedLineNames, ["Specialty rigging"]);
    assert.equal(lines[0].rateBasis, "Vendor ballpark");
    assert.match(result.warnings[0], /Specialty rigging/);
  });

  test("does not duplicate a warning the model already wrote", () => {
    const lines = [
      line({
        name: "Drone operator",
        rateBasis: "Assumed",
        sourceClass: ASSUMPTION_SOURCE_CLASS,
      }),
    ];
    const existing = ["Drone operator rate is an assumption; confirm with the vendor."];

    const result = normalizeLineProvenance(lines, existing);

    assert.deepEqual(result.warnings, existing);
    assert.deepEqual(result.flaggedLineNames, []);
  });

  test("writes one warning for a line repeated across paths", () => {
    const lines = [
      line({ name: "Wardrobe / props allowance" }),
      line({ name: "Wardrobe / props allowance", unitRate: 900, lineTotal: 900 }),
    ];

    const result = normalizeLineProvenance(lines, []);

    assert.equal(result.warnings.length, 1);
    assert.deepEqual(result.labelledLineNames, ["Wardrobe / props allowance"]);
  });

  test("treats whitespace-only provenance as missing", () => {
    const lines = [line({ name: "Catering", rateBasis: "   ", sourceClass: "  " })];

    normalizeLineProvenance(lines, []);

    assert.equal(lines[0].rateBasis, ASSUMPTION_RATE_BASIS);
    assert.equal(lines[0].sourceClass, ASSUMPTION_SOURCE_CLASS);
  });

  test("a source class that cannot exist on this surface is not honoured", () => {
    // Live runs on 2026-08-06 produced 1 to 5 of these per public estimate:
    // lines claiming the company rate card on a surface with no company.
    const lines = [
      line({
        name: "Studio stage day",
        rateBasis: "Company rate card, stage day",
        sourceClass: "tenant_rate_card",
        confidence: "high",
      }),
    ];

    const result = normalizeLineProvenance(lines, []);

    assert.equal(lines[0].sourceClass, ASSUMPTION_SOURCE_CLASS);
    // The claimed basis described the card that is not there, so it goes too.
    assert.equal(lines[0].rateBasis, ASSUMPTION_RATE_BASIS);
    assert.equal(lines[0].confidence, "low");
    assert.deepEqual(result.labelledLineNames, ["Studio stage day"]);
    assert.match(result.warnings[0], /Studio stage day/);
  });

  test("a genuinely grounded source class survives", () => {
    // Only the impossible one is rewritten. Baseline-table and retrieval
    // grounding are real on a public estimate and must be left alone.
    for (const sourceClass of [
      "official_rate_reference",
      "field_intelligence",
      "curated_bid_strategy",
    ]) {
      const lines = [
        line({ name: "Gaffer day", rateBasis: "DFW baseline", sourceClass }),
      ];
      normalizeLineProvenance(lines, []);
      assert.equal(lines[0].sourceClass, sourceClass);
      assert.equal(lines[0].rateBasis, "DFW baseline");
    }
  });

  test("the written basis claims no source", () => {
    // If this string ever names a rate table, market, or document, the guard is
    // being satisfied with a fabricated citation.
    assert.doesNotMatch(ASSUMPTION_RATE_BASIS, /rate card|reference table|AICP/i);
    assert.match(ASSUMPTION_RATE_BASIS, /assumption/i);
  });
});
