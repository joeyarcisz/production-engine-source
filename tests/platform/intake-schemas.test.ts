/**
 * The named intake/scope schemas (Phase 5 model-call contract, C3). Proves each
 * schema accepts a valid shape and REJECTS the off-contract shapes the retry/
 * repair loop must catch, including the money-safety refinement on the scope
 * packet (low ≤ base ≤ high fails closed).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  intakeExtractionResultSchema,
  parsedBriefSchema,
  scopePacketSchema,
} from "../../lib/intake/schemas";

describe("intake schemas", () => {
  test("intakeExtractionResult accepts a valid read and defaults warnings", () => {
    const parsed = intakeExtractionResultSchema.parse({ text: "hello", readable: true });
    assert.deepEqual(parsed.warnings, []);
    assert.equal(parsed.readable, true);
  });

  test("intakeExtractionResult rejects a non-boolean readable", () => {
    assert.equal(intakeExtractionResultSchema.safeParse({ text: "x", readable: "yes" }).success, false);
  });

  test("parsedBrief requires a title and a completeness enum", () => {
    const ok = parsedBriefSchema.parse({ title: "Spot", summary: "", completeness: "sparse" });
    assert.equal(ok.budgetHintCents, null);
    assert.deepEqual(ok.deliverables, []);
    assert.equal(parsedBriefSchema.safeParse({ summary: "", completeness: "sparse" }).success, false);
    assert.equal(parsedBriefSchema.safeParse({ title: "x", summary: "", completeness: "wat" }).success, false);
  });

  test("parsedBrief rejects fractional-cent and negative budget anchors", () => {
    assert.equal(
      parsedBriefSchema.safeParse({ title: "x", summary: "", completeness: "rich", budgetHintCents: 10.5 }).success,
      false
    );
    assert.equal(
      parsedBriefSchema.safeParse({ title: "x", summary: "", completeness: "rich", budgetHintCents: -1 }).success,
      false
    );
  });

  test("parsedBrief rejects budget anchors beyond INT4 (DB column bound)", () => {
    assert.equal(
      parsedBriefSchema.safeParse({
        title: "x",
        summary: "",
        completeness: "rich",
        budgetHintCents: 2_500_000_000,
      }).success,
      false
    );
    assert.equal(
      parsedBriefSchema.safeParse({
        title: "x",
        summary: "",
        completeness: "rich",
        budgetHintCents: 2_147_483_647,
      }).success,
      true
    );
  });

  test("scopePacket accepts a monotone read", () => {
    const packet = scopePacketSchema.parse({
      lowCents: 800000,
      baseCents: 1000000,
      highCents: 1250000,
      confidence: { percent: 72, grade: "B", signals: [] },
      rationale: "Base is the recommended right-way production.",
    });
    assert.equal(packet.baseCents, 1000000);
    assert.deepEqual(packet.exclusions, []);
  });

  test("scopePacket fails closed when low > base > high is violated", () => {
    const bad = scopePacketSchema.safeParse({
      lowCents: 1200000,
      baseCents: 1000000,
      highCents: 800000,
      confidence: { percent: 50, grade: "C" },
      rationale: "inverted",
    });
    assert.equal(bad.success, false);
  });

  test("scopePacket rejects an out-of-range confidence percent", () => {
    assert.equal(
      scopePacketSchema.safeParse({
        lowCents: 1,
        baseCents: 2,
        highCents: 3,
        confidence: { percent: 140, grade: "A" },
        rationale: "x",
      }).success,
      false
    );
  });
});
