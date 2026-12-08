/**
 * AI credit exhaustion must not look like a generic bug.
 *
 * The AI SDK masks stream error text by default, so when the gateway balance
 * hits zero every assistant surface prints "The assistant hit an error. Send
 * that again." and the real cause lives only in the platform logs. Nobody
 * looking at the screen can tell a billing pause from a code defect. This has
 * already cost this project one incident.
 *
 * These tests pin the classifier to the verbatim gateway message, keep every
 * other error masked, and keep the two audiences separate: an operator gets
 * the vendor and the fix, a customer or an anonymous visitor gets a truthful
 * pause notice with no billing internals in it.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  AI_CAPACITY_PAUSED_MESSAGE,
  AI_CREDITS_EXHAUSTED_MESSAGE,
  AI_ESTIMATE_REVIEW_MESSAGE,
  creditExhaustionResponse,
  isCreditBalanceError,
  isCreditsExhaustedMessage,
  isEstimateIntegrityError,
  operatorStreamErrorMessage,
  tenantStreamErrorMessage,
} from "../../lib/ai-stream-error";

/** Shaped like the real one without importing the finalizer closure. */
function integrityError(): Error {
  const error = new Error(
    "Estimate integrity review required: provenance_coverage: offending lines: Wardrobe / props allowance",
  );
  error.name = "EstimateIntegrityError";
  return error;
}

// Verbatim from the AI Gateway at zero balance.
const GATEWAY_MESSAGE =
  "A positive credit balance is required for all requests, including BYOK, so fallback providers remain available. Add credits to continue.";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("classifies the gateway credit-balance error", () => {
  assert.equal(isCreditBalanceError(new Error(GATEWAY_MESSAGE)), true);
  assert.equal(isCreditBalanceError(GATEWAY_MESSAGE), true);
  assert.equal(
    operatorStreamErrorMessage(new Error(GATEWAY_MESSAGE)),
    AI_CREDITS_EXHAUSTED_MESSAGE
  );
  assert.equal(
    tenantStreamErrorMessage(new Error(GATEWAY_MESSAGE)),
    AI_CAPACITY_PAUSED_MESSAGE
  );
});

test("masks every other error", () => {
  assert.equal(isCreditBalanceError(new Error("ECONNRESET")), false);
  assert.equal(operatorStreamErrorMessage(new Error("ECONNRESET")), "error");
  assert.equal(tenantStreamErrorMessage(new Error("ECONNRESET")), "error");
  assert.equal(operatorStreamErrorMessage(undefined), "error");
});

test("panel matcher recognizes only the two classified messages", () => {
  assert.equal(isCreditsExhaustedMessage(AI_CREDITS_EXHAUSTED_MESSAGE), true);
  assert.equal(isCreditsExhaustedMessage(AI_CAPACITY_PAUSED_MESSAGE), true);
  assert.equal(isCreditsExhaustedMessage("error"), false);
  assert.equal(isCreditsExhaustedMessage("An error occurred."), false);
  assert.equal(isCreditsExhaustedMessage(null), false);
  assert.equal(isCreditsExhaustedMessage(undefined), false);
});

/**
 * A blocking integrity check is the estimator refusing to publish numbers it
 * cannot source. On 2026-08-06 that refusal reached public visitors as an HTTP
 * 500 with the body {"error":"Internal server error"}, so a deliberate quality
 * decision was indistinguishable from a crash.
 */
test("an integrity refusal answers 422, not 500", async () => {
  assert.equal(isEstimateIntegrityError(integrityError()), true);
  assert.equal(isEstimateIntegrityError(new Error("ECONNRESET")), false);

  const response = creditExhaustionResponse(integrityError(), "tenant");
  assert.ok(response, "integrity refusal must not fall through to the 500");
  assert.equal(response.status, 422);
  assert.equal(await response.text(), AI_ESTIMATE_REVIEW_MESSAGE);
});

test("an integrity refusal reaches the panel verbatim on both audiences", () => {
  assert.equal(
    tenantStreamErrorMessage(integrityError()),
    AI_ESTIMATE_REVIEW_MESSAGE,
  );
  assert.equal(
    operatorStreamErrorMessage(integrityError()),
    AI_ESTIMATE_REVIEW_MESSAGE,
  );
  assert.equal(isCreditsExhaustedMessage(AI_ESTIMATE_REVIEW_MESSAGE), true);
});

test("the integrity message leaks no internal guard names", () => {
  // A visitor cannot act on "provenance_coverage" and should not be shown it.
  for (const leak of [/provenance/i, /sourceClass/i, /rateBasis/i, /guard/i]) {
    assert.ok(
      !leak.test(AI_ESTIMATE_REVIEW_MESSAGE),
      `internal detail ${leak} leaked to the visitor`,
    );
  }
  assert.ok(!AI_ESTIMATE_REVIEW_MESSAGE.includes("\u2014"), "no em dash in product copy");
});

test("the client-facing message carries no billing internals", () => {
  assert.ok(!/credit/i.test(AI_CAPACITY_PAUSED_MESSAGE));
  assert.ok(!/gateway/i.test(AI_CAPACITY_PAUSED_MESSAGE));
  assert.ok(!/top[ -]?up/i.test(AI_CAPACITY_PAUSED_MESSAGE));
  for (const m of [AI_CREDITS_EXHAUSTED_MESSAGE, AI_CAPACITY_PAUSED_MESSAGE]) {
    assert.ok(!m.includes("\u2014"), "no em dash in product copy");
    assert.ok(!/Geared Like A Machine|GLM-\d/.test(m));
  }
});

test("the three-path estimator answers 503 with the real cause, not a generic 500", () => {
  // The parallel estimator generates before it opens a stream, so exhaustion
  // throws into the route catch. onError on the stream never sees it.
  const operator = creditExhaustionResponse(new Error(GATEWAY_MESSAGE), "operator");
  const tenant = creditExhaustionResponse(new Error(GATEWAY_MESSAGE), "tenant");
  assert.ok(operator && tenant);
  assert.equal(operator.status, 503);
  assert.equal(tenant.status, 503);
  assert.equal(creditExhaustionResponse(new Error("ECONNRESET"), "operator"), null);
});

test("the 503 body is the message itself, because the AI SDK uses it as error.message", async () => {
  const res = creditExhaustionResponse(new Error(GATEWAY_MESSAGE), "tenant");
  assert.ok(res);
  assert.equal(await res.text(), AI_CAPACITY_PAUSED_MESSAGE);
  assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
});

test("every AI stream route classifies its errors instead of masking them", () => {
  const operatorRoutes = [
    "app/api/admin/cinematography-ask/route.ts",
    "app/api/estimates/ai-panel/route.ts",
    "app/api/production/projects/[id]/cinematography/chat/route.ts",
    "app/api/scope-engine/briefs/[id]/generate/route.ts",
    "lib/project-assistant-chat.ts",
  ];
  const tenantRoutes = [
    "app/api/estimates/ai/route.ts",
    "app/api/app/estimates/ai/route.ts",
  ];

  for (const rel of operatorRoutes) {
    const source = read(rel);
    const routesThroughSharedEstimator = source.includes(
      "respondWithEstimatorGeneration",
    );
    assert.match(
      source,
      routesThroughSharedEstimator
        ? /streamErrorMessage: operatorStreamErrorMessage/
        : /toUIMessageStreamResponse\(\{ onError: operatorStreamErrorMessage \}\)/,
      `${rel} must pass onError or a zero balance is indistinguishable from a code bug.`
    );
  }
  for (const rel of tenantRoutes) {
    const source = read(rel);
    const routesThroughSharedEstimator = source.includes(
      "respondWithEstimatorGeneration",
    );
    assert.match(
      source,
      routesThroughSharedEstimator
        ? /streamErrorMessage: tenantStreamErrorMessage/
        : /toUIMessageStreamResponse\(\{ onError: tenantStreamErrorMessage \}\)/,
      `${rel} must pass onError.`
    );
    assert.match(
      source,
      /creditExhaustionResponse\(error, "tenant"\)/,
      `${rel} must classify in its catch: the parallel estimator throws before the stream opens.`
    );
  }

  const sharedEstimator = read("lib/estimator-generate.ts");
  assert.match(
    sharedEstimator,
    /onError: \(error\) => \{[\s\S]*?return opts\.streamErrorMessage\(error\);/,
    "the shared estimator stream must apply the audience classifier supplied by its route",
  );
});

test("every chat panel renders the classified message instead of its generic copy", () => {
  const panels = [
    "components/admin/ScopeEngineChat.tsx",
    "components/admin/ProjectBotPanel.tsx",
    "components/admin/production/project-shell/ProjectAssistantPromptBar.tsx",
    "components/admin/AIEstimatePanel.tsx",
  ];
  for (const rel of panels) {
    const source = read(rel);
    assert.ok(
      source.includes('from "@/lib/ai-stream-error"'),
      `${rel} must import the matcher.`
    );
    assert.match(
      source,
      /isCreditsExhaustedMessage\(error\?\.message\)/,
      `${rel} must render the classified message verbatim and keep its generic copy for everything else.`
    );
  }
});
