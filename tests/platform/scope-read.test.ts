/**
 * Deterministic scope-read math (Phase 5). Proves the Low/Base/High bands are
 * monotone integer cents around a server-computed base, and that confidence is a
 * real, signal-backed percentage + grade (a terrible brief scores low but still
 * yields numbers, never a crash, never fake certainty).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { scopeBands, computeConfidence, gradeForPercent } from "../../lib/intake/scope-read";

describe("scope-read math", () => {
  test("bands are monotone integer cents around the base", () => {
    const b = scopeBands(1_000_000);
    assert.equal(b.baseCents, 1_000_000);
    assert.equal(b.lowCents, 850_000);
    assert.equal(b.highCents, 1_250_000);
    assert.ok(Number.isInteger(b.lowCents) && Number.isInteger(b.highCents));
    assert.ok(b.lowCents <= b.baseCents && b.baseCents <= b.highCents);
  });

  test("bands reject non-integer cents", () => {
    assert.throws(() => scopeBands(1000.5));
  });

  test("grade thresholds map as documented", () => {
    assert.equal(gradeForPercent(85), "A");
    assert.equal(gradeForPercent(65), "B");
    assert.equal(gradeForPercent(45), "C");
    assert.equal(gradeForPercent(20), "D");
  });

  test("a rich, anchored, curated brief scores high", () => {
    const c = computeConfidence({
      extractionOk: true,
      completeness: "rich",
      hasBudgetAnchor: true,
      openQuestionCount: 0,
      rateSourceQuality: "curated",
    });
    assert.equal(c.percent, 100);
    assert.equal(c.grade, "A");
    assert.ok(c.signals.length >= 4);
  });

  test("a terrible brief still yields a real (low) confidence, not a crash", () => {
    const c = computeConfidence({
      extractionOk: false,
      completeness: "sparse",
      hasBudgetAnchor: false,
      openQuestionCount: 9,
      rateSourceQuality: "assumption",
    });
    assert.ok(c.percent >= 0 && c.percent <= 100);
    assert.equal(c.grade, "D");
    assert.ok(c.signals.some((s) => s.key === "extraction"));
  });
});
