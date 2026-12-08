import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isTransientModelGatewayError,
  withModelGatewayRetry,
} from "../../lib/model-gateway-retry";
import { ModelCallError, runStructuredModelCall } from "../../lib/ai/model-call";
import { z } from "zod";

/**
 * The estimator is the product. A single 429 from the AI gateway used to fail
 * it outright, because the classifier and backoff that could have ridden it
 * out lived privately inside one unrelated module. These hold the shared
 * version to the behaviour that module had, and hold the contract loop to
 * telling transport failure apart from an off-contract answer.
 */

const fast = { baseMs: 1, route: "test" } as const;

test("a rate limit or a bad gateway is worth trying again", () => {
  for (const error of [
    Object.assign(new Error("Too Many Requests"), { status: 429 }),
    new Error("Bad Gateway"),
    new Error("Service Unavailable"),
    new Error("Gateway Timeout"),
    Object.assign(new Error("upstream"), { statusCode: 503 }),
    new Error("read ECONNRESET"),
    new Error("ETIMEDOUT"),
    new Error("GatewayInternalServerError"),
  ]) {
    assert.equal(isTransientModelGatewayError(error), true, String(error));
  }
});

test("a status buried in the cause chain still counts", () => {
  const wrapped = new Error("AI_APICallError", {
    cause: new Error("provider said", { cause: Object.assign(new Error("nope"), { status: 502 }) }),
  });
  assert.equal(
    isTransientModelGatewayError(wrapped),
    true,
    "the SDK wraps gateway failures; reading only the top error misses every one",
  );
});

test("a permanent failure is not retried into three of the same", () => {
  for (const error of [
    Object.assign(new Error("Unauthorized"), { status: 401 }),
    Object.assign(new Error("Bad Request"), { status: 400 }),
    new Error("prompt is too long"),
    new Error("schema validation failed"),
  ]) {
    assert.equal(isTransientModelGatewayError(error), false, String(error));
  }
});

test("a dollar figure in an echoed prompt is not a status code", () => {
  assert.equal(
    isTransientModelGatewayError(new Error("Invalid line item: rate $500/day exceeds cap")),
    false,
    "an unanchored match here turns one permanent failure into three",
  );
});

test("a transient failure is ridden out and the caller never sees it", async () => {
  let attempts = 0;
  const value = await withModelGatewayRetry(async () => {
    attempts += 1;
    if (attempts < 3) throw Object.assign(new Error("Too Many Requests"), { status: 429 });
    return "ok";
  }, fast);
  assert.equal(value, "ok");
  assert.equal(attempts, 3);
});

test("a permanent failure is rethrown from the first attempt, unchanged", async () => {
  let attempts = 0;
  const thrown = Object.assign(new Error("Unauthorized"), { status: 401 });
  await assert.rejects(
    withModelGatewayRetry(async () => {
      attempts += 1;
      throw thrown;
    }, fast),
    (error: unknown) => error === thrown,
  );
  assert.equal(attempts, 1, "retrying a 401 only triples the wait before the same answer");
});

test("a gateway that stays down gives up rather than looping", async () => {
  let attempts = 0;
  await assert.rejects(
    withModelGatewayRetry(async () => {
      attempts += 1;
      throw new Error("Service Unavailable");
    }, fast),
    /Service Unavailable/,
  );
  assert.equal(attempts, 3);
});

const schema = z.object({ answer: z.string() });

test("a transient failure does not spend a repair attempt", async () => {
  let calls = 0;
  const { data, diagnostics } = await runStructuredModelCall({
    name: "test.contract",
    schema,
    model: "test-model",
    prompt: "go",
    generate: async () => {
      calls += 1;
      if (calls === 1) throw new Error("Bad Gateway");
      return { object: { answer: "hi" } };
    },
  });
  assert.equal(data.answer, "hi");
  assert.equal(calls, 2);
  assert.equal(
    diagnostics.attempts,
    1,
    "the gateway hiccup happened inside attempt 1; it is not a repair",
  );
  assert.equal(diagnostics.repaired, false);
  assert.deepEqual(diagnostics.validationErrors, []);
});

test("an off-contract answer still gets repaired, and says so", async () => {
  let calls = 0;
  const { data, diagnostics } = await runStructuredModelCall({
    name: "test.contract",
    schema,
    model: "test-model",
    prompt: "go",
    generate: async ({ repairNote }) => {
      calls += 1;
      if (calls === 1) return { object: { answer: 42 } };
      assert.match(repairNote ?? "", /rejected/, "attempt 2 must be told what was wrong");
      return { object: { answer: "hi" } };
    },
  });
  assert.equal(data.answer, "hi");
  assert.equal(diagnostics.attempts, 2);
  assert.equal(diagnostics.repaired, true);
  assert.equal(diagnostics.validationErrors.length, 1);
});

test("a gateway that never recovers surfaces as transport, not as a schema failure", async () => {
  await assert.rejects(
    runStructuredModelCall({
      name: "test.contract",
      schema,
      model: "test-model",
      prompt: "go",
      generate: async () => {
        throw new Error("Service Unavailable");
      },
    }),
    (error: unknown) => {
      assert.ok(
        !(error instanceof ModelCallError),
        "reporting a down gateway as a failed contract sends the caller looking at the prompt",
      );
      return /Service Unavailable/.test(String(error));
    },
  );
});

test("every awaited model call is covered, and streaming is left to its own path", () => {
  const unprotected: string[] = [];
  for (const rel of [
    "lib/scope-packet-generation.ts",
    "lib/assistant-script.ts",
    "lib/parse-brief.ts",
    "lib/document-intake.ts",
    "lib/estimator-budget-guard.ts",
    "lib/estimator-tool-repair.ts",
    "lib/scope-estimate-generation.ts",
    "lib/ai/model-call.ts",
  ]) {
    const source = readFileSync(rel, "utf8");
    if (!/withModelGatewayRetry/.test(source)) unprotected.push(rel);
  }
  assert.deepEqual(
    unprotected,
    [],
    "an awaited model call with no retry fails the whole request on one rate limit",
  );

  // lib/estimator-generate.ts keeps its own loop on purpose: it revalidates the
  // tool payload inside the retry, so it must retry more than transport.
  assert.match(
    readFileSync("lib/estimator-generate.ts", "utf8"),
    /async function withRetry/,
    "the generation path's own retry validates the payload and is not replaceable by this one",
  );
});

test("the retry module stays outside the marketing stack's forbidden directory", () => {
  assert.doesNotMatch(
    readFileSync("lib/model-gateway-retry.ts", "utf8"),
    /from "@\/lib\/(prisma|tenant-context|app-auth)"/,
    "the public estimator imports this; a tenant dependency here breaks its isolation",
  );
  // The classifier and reranker are JEV calls now (lib/jev-retrieval.ts),
  // and the public estimator reaches them, so they must stay tenant-free.
  assert.doesNotMatch(
    readFileSync("lib/jev-retrieval.ts", "utf8") + readFileSync("lib/jev-core.ts", "utf8"),
    /from "(@\/lib\/|\.\.?\/)(prisma|tenant-context|app-auth|ai\/)/,
    "lib/jev-retrieval.ts is in the marketing closure and must not reach tenant scope",
  );
});

test("the contract module no longer claims coverage it does not have", () => {
  const source = readFileSync("lib/ai/model-call.ts", "utf8");
  assert.doesNotMatch(
    source,
    /Every non-embedding LLM call in the app runtime\s+\* routes through/,
    "a false account of coverage is what stops the next reader looking",
  );
});
