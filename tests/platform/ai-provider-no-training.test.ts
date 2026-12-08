import assert from "node:assert/strict";
import test from "node:test";
import { createGateway } from "@ai-sdk/gateway";
import { wrapLanguageModel } from "ai";
import { DEFAULT_MAX_OUTPUT_TOKENS } from "../../lib/ai/call-bound";
import { spendMeteringMiddleware } from "../../lib/ai/provider";

test("shared language provider enforces no-training on generate and stream without losing options", async () => {
  const requests: Array<Record<string, unknown>> = [];
  const base = createGateway({
    apiKey: "synthetic-test-key",
    fetch: async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      // Stop at the real gateway transport before any network request.
      throw new Error("synthetic transport interception");
    },
  });
  // This test covers the production parameter hook and real SDK serialization.
  // Billing wrappers have their own spend-guard coverage; including them here
  // would make this no-network test depend on CI database/billing configuration.
  assert.equal(typeof spendMeteringMiddleware.transformParams, "function");
  const model = wrapLanguageModel({
    model: base.languageModel("anthropic/claude-sonnet-4.6"),
    middleware: {
      specificationVersion: "v3",
      transformParams: spendMeteringMiddleware.transformParams,
    },
  });
  for (const maxOutputTokens of [undefined, 1234]) {
    for (const method of ["doGenerate", "doStream"] as const) {
      for (const gateway of [undefined, { disallowPromptTraining: false, order: ["anthropic"] }]) {
        const providerOptions = { anthropic: { thinking: { type: "disabled" } }, ...(gateway ? { gateway } : {}) };
        const before = JSON.stringify(providerOptions);
        const requestCount = requests.length;
        await assert.rejects(Promise.resolve(model[method]({ prompt: [], providerOptions, maxOutputTokens })));
        assert.equal(JSON.stringify(providerOptions), before, "caller options are not mutated");
        assert.equal(requests.length, requestCount + 1, `${method} must reach the gateway transport`);
        const body = requests.at(-1)!;
        assert.equal(body.maxOutputTokens, maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS);
        const options = body.providerOptions as Record<string, Record<string, unknown>>;
        assert.equal(options.gateway.disallowPromptTraining, true, method);
        assert.deepEqual(options.anthropic, providerOptions.anthropic);
        if (gateway) assert.deepEqual(options.gateway.order, ["anthropic"]);
      }
    }
  }
  assert.equal(requests.length, 8, "each path must reach the intercepted SDK transport");
});
