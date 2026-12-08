/**
 * generatedLineItemSchema null-tolerance: models emit explicit nulls for
 * optional fields they cannot ground (the provenance rules ask them to be
 * honest about that), and the schema must treat null as absent instead of
 * rejecting the whole estimate. Regression for the live med-spa probe whose
 * three-path payload was rejected over sourceDocument: null.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { generatedLineItemSchema, normalizeGeneratedLineItem } from "../../lib/line-item";
import { generateEstimateInputSchema } from "../../lib/estimator-tools";

const nullHeavyLine = {
  name: "SAG-AFTRA Principal Session (assumption)",
  category: "TALENT",
  department: "Talent",
  rateType: "FLAT",
  unitRate: 800,
  quantity: 1,
  days: 1,
  lineTotal: 800,
  notes: null,
  baseRate: null,
  markupPercent: null,
  isOwnerLabor: null,
  rateBasis: null,
  sourceClass: "estimator_assumption",
  sourceDocument: null,
  confidence: "low",
};

describe("generatedLineItemSchema null-tolerant optionals", () => {
  test("accepts explicit nulls on every optional field", () => {
    const parsed = generatedLineItemSchema.parse(nullHeavyLine);
    assert.equal(parsed.sourceClass, "estimator_assumption");
    assert.equal(parsed.confidence, "low");
  });

  test("accepts null confidence instead of failing the enum", () => {
    const parsed = generatedLineItemSchema.parse({ ...nullHeavyLine, confidence: null });
    assert.equal(parsed.confidence, null);
  });

  test("accepts fractional days on a half-day line and computes the total", () => {
    const parsed = generatedLineItemSchema.parse({
      ...nullHeavyLine,
      name: "DP (half day)",
      rateType: "DAY",
      unitRate: 1000,
      days: 0.5,
      lineTotal: 500,
    });
    const { line } = normalizeGeneratedLineItem(parsed);
    // A half day is still accepted, but it no longer leaves the schema as a
    // fraction. days is an Int column and the Prisma query engine truncates a
    // fractional Int toward zero without erroring, so 0.5 used to persist as
    // 0 and the line quietly priced at $0. The fraction moves into quantity,
    // which is a Float on both sides, and the money does not move.
    assert.equal(line.days, 1);
    assert.equal(line.quantity, 0.5);
    assert.equal(line.lineTotalCents, 50_000);
  });

  test("normalizeGeneratedLineItem coerces nulls to absent", () => {
    const parsed = generatedLineItemSchema.parse(nullHeavyLine);
    const { line } = normalizeGeneratedLineItem(parsed);
    assert.equal(line.unitRateCents, 80_000);
    assert.equal(line.baseRateCents, undefined);
    assert.equal(line.rateBasis, undefined);
    assert.equal(line.sourceDocument, undefined);
    assert.equal(line.isOwnerLabor, undefined);
  });

  test("a three-path payload with null-optional lines passes the tool schema", () => {
    const path = {
      summary: "Lean scope",
      shootDays: 1,
      crewShape: "2-person: DP, sound",
      lineItems: [nullHeavyLine],
      notIncluded: ["Second camera"],
      whyTheseNumbers: "Tight one-day scope.",
      confidence: "medium",
    };
    const parsed = generateEstimateInputSchema.safeParse({
      title: "Med-spa testimonial",
      projectType: "Corporate Interview/Testimonial",
      market: "New Orleans, LA",
      paths: { minimum: path, right: path, premium: path },
      recommendedPath: "right",
      recommendationReason: "Right covers the brief.",
      priceMovers: ["Usage terms"],
      warnings: ["SAG scale and Louisiana incentives are assumptions; verify before sending."],
      assumptions: ["Client location provided at no fee."],
      terms: [
        "Estimate valid for 14 days.",
        "Fifty percent deposit to book; balance on delivery.",
        "Two revision rounds included.",
      ],
    });
    assert.equal(parsed.success, true, JSON.stringify(parsed.success ? null : parsed.error.issues));
  });
});
