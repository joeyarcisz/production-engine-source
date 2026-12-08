/**
 * The price check reaches the browser through browserEstimatePayload and the
 * generation stream (lib/estimator-generate). The server-only integrity
 * report never leaves; the position-only check does, the historical dollars
 * only for a platform owner viewer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { browserEstimatePayload, respondWithEstimatorGeneration } from "../../lib/estimator-generate";
import { POSITION_ONLY } from "../../lib/estimate-price-check";
import type { FinalizedThreePathEstimate } from "../../lib/estimate-integrity";
import type { EstimateMoneyLineItem } from "../../lib/estimate-money";

const flat = (total: number): EstimateMoneyLineItem => ({
  name: "Package",
  category: "CREW",
  rateType: "FLAT",
  unitRate: total,
  quantity: 1,
  days: 1,
  lineTotal: total,
});

function fixture(): FinalizedThreePathEstimate {
  return {
    title: "Brand spot",
    projectType: "Commercial",
    market: "National",
    paths: {
      minimum: { lineItems: [flat(1500)] },
      right: { lineItems: [flat(3000)] },
      premium: { lineItems: [flat(9000)] },
    },
    recommendedPath: "right",
    recommendationReason: "Right covers the brief.",
    priceMovers: [],
    warnings: [],
    assumptions: [],
    terms: [],
    integrity: {
      schemaVersion: "estimate-integrity.v1",
      finalizer: "finalizeEstimateIntegrity",
      routeLabel: "test",
      status: "ok",
      removedSyntheticLineCount: 0,
      removedTargetProseCount: 0,
      guardrails: {},
      behaviorChecks: [
        {
          id: "calibration_position",
          passed: true,
          detail: "within_band (commercial_production, 1.2x median)",
        },
      ],
      provenance: { lineCount: 3, groundedLineCount: 3, assumptionLineCount: 0 },
      totals: { minimum: 1500, right: 3000, premium: 9000 },
      budgetGuard: null,
      blockingReasons: [],
    },
  } as unknown as FinalizedThreePathEstimate;
}

test("browserEstimatePayload strips integrity and gives a position-only check by default", () => {
  const payload = browserEstimatePayload(fixture(), POSITION_ONLY);
  assert.equal("integrity" in payload, false);
  assert.ok(payload.priceChecks.minimum);
  assert.ok(payload.priceChecks.right);
  assert.ok(payload.priceChecks.premium);
  for (const check of Object.values(payload.priceChecks)) {
    assert.equal(check && "dollars" in check, false);
  }
});

test("browserEstimatePayload gives the right path's band dollars to a platform owner viewer", () => {
  const payload = browserEstimatePayload(fixture(), { showDollars: true });
  assert.ok(payload.priceChecks.right?.dollars);
});

test("an estimate the price check cannot read still ships, with no checks", () => {
  const unreadable = { title: "Brand spot", paths: {} } as unknown as FinalizedThreePathEstimate;
  const payload = browserEstimatePayload(unreadable, { showDollars: true });
  assert.equal(payload.title, "Brand spot");
  assert.deepEqual(payload.priceChecks, { minimum: null, right: null, premium: null });
});

const baseParams = {
  basePrompt: "system",
  ragContext: "",
  messages: [{ role: "user" as const, content: "Brand spot, one shoot day." }],
  mode: "quick" as const,
  model: "test/model",
  routeLabel: "test-route",
  sideEffectPolicy: "best_effort" as const,
  streamErrorMessage: (error: unknown) => `mapped:${(error as Error).message}`,
};

async function readBody(res: Response): Promise<string> {
  return res.text();
}

test("the generation stream carries priceChecks, never the integrity report or the calibration multiple, and no dollars by default", async () => {
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    generate: async () => ({
      kind: "estimate",
      estimate: fixture(),
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }),
  });
  const body = await readBody(res);
  assert.match(body, /priceChecks/);
  assert.doesNotMatch(body, /integrity/);
  assert.doesNotMatch(body, /x median/);
  assert.doesNotMatch(body, /dollars/);
});

test("the generation stream carries dollars for a platform owner viewer", async () => {
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    priceCheckViewer: { showDollars: true },
    generate: async () => ({
      kind: "estimate",
      estimate: fixture(),
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }),
  });
  const body = await readBody(res);
  assert.match(body, /dollars/);
});
