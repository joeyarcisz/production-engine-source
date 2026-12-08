/**
 * JEV reads the brief before any model spend. Every fetch here is a fake, and
 * the generator is an injected seam, so nothing in this file can spend money.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { runWithTenant } from "../../lib/tenant-context";
import { BRIEF_GATE_THRESHOLD, gateBriefWithJev } from "../../lib/ai/jev-scope-review";
import { respondWithEstimatorGeneration } from "../../lib/estimator-generate";

const env = { PE_JEV_REVIEW_ENABLED: "true", PE_JEV_REVIEW_TENANT_IDS: "tenant-a", TYPESAFE_API_KEY: "synthetic-key" };

function jevAnswering(p: { deliverables_unclear: number; filming_duration_unclear: number }, sent: string[][] = []): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body));
    sent.push(Object.keys(request.questions));
    return Response.json({
      model: "jev-1.13.0",
      answers: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { type: "noul", noul: v }])),
    });
  }) as typeof fetch;
}
// The spend gate needs a database; these tests are about JEV, so it allows.
const allowSpend = async () => undefined;
const gate = (fetcher: typeof fetch, configuration: Record<string, string> = env) =>
  runWithTenant({ tenantId: "tenant-a" }, () => gateBriefWithJev("We need a video.", { env: configuration, fetcher, spendGate: allowSpend }));

test("a confident gap asks the most-missing question, and sends only the two brief questions", async () => {
  const sent: string[][] = [];
  const question = await gate(jevAnswering({ deliverables_unclear: 0.9, filming_duration_unclear: 0.97 }, sent));
  assert.match(question?.text ?? "", /filming/);
  assert.deepEqual(sent, [["deliverables_unclear", "filming_duration_unclear"]]);
});

test("below the threshold the brief is priced with assumptions", async () => {
  const just = BRIEF_GATE_THRESHOLD - 0.01;
  assert.equal(await gate(jevAnswering({ deliverables_unclear: just, filming_duration_unclear: just })), null);
});

test("disabled or unavailable JEV never blocks a brief", async () => {
  const unused = (async () => { throw new Error("must not call"); }) as typeof fetch;
  assert.equal(await gate(unused, { ...env, PE_JEV_REVIEW_ENABLED: "false" }), null);
  assert.equal(await gate((async () => new Response("down", { status: 503 })) as typeof fetch), null);
});

async function readSse(res: Response): Promise<Array<Record<string, unknown>>> {
  return (await res.text())
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => line.slice(6))
    .filter((body) => body !== "[DONE]")
    .map((body) => JSON.parse(body) as Record<string, unknown>);
}

const ask = { text: "How much filming does this need?", context: "c", impact: "i" };
const baseParams = {
  basePrompt: "system",
  ragContext: "",
  mode: "quick" as const,
  model: "anthropic/claude-opus-4.7",
  routeLabel: "test",
  sideEffectPolicy: "best_effort" as const,
  streamErrorMessage: () => "failed",
};

test("a gated first turn still ships the estimate, priced as a range, then asks", async () => {
  const prompts: string[] = [];
  const estimate = { paths: {}, assumptions: [], warnings: [] } as never;
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    messages: [{ role: "user", content: "We need a video." }],
    gateBrief: async () => ask,
    generate: async (args) => {
      prompts.push(args.basePrompt);
      return { kind: "estimate", estimate, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
    },
  });
  const tools = (await readSse(res))
    .filter((part) => part.type === "tool-input-available")
    .map((part) => part.toolName);
  assert.deepEqual(tools, ["generate_estimate", "ask_question"]);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /OPEN QUESTION/);
  assert.match(prompts[0], /How much filming does this need\?/);
});

test("an ungated first turn gets the estimate with no question and the plain prompt", async () => {
  const prompts: string[] = [];
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    messages: [{ role: "user", content: "One 60-second brand film, one shoot day in Dallas." }],
    gateBrief: async () => null,
    generate: async (args) => {
      prompts.push(args.basePrompt);
      return { kind: "estimate", estimate: { paths: {}, assumptions: [], warnings: [] } as never, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
    },
  });
  const tools = (await readSse(res))
    .filter((part) => part.type === "tool-input-available")
    .map((part) => part.toolName);
  assert.deepEqual(tools, ["generate_estimate"]);
  assert.deepEqual(prompts, ["system"]);
});

test("a later turn carries the answer, so the gate is not consulted again", async () => {
  let gated = 0;
  let generated = 0;
  const res = await respondWithEstimatorGeneration({
    ...baseParams,
    messages: [
      { role: "user", content: "We need a video." },
      { role: "assistant", content: "How much filming does this need?" },
      { role: "user", content: "One full day." },
    ],
    gateBrief: async () => { gated += 1; return ask; },
    generate: async () => { generated += 1; return { kind: "question", question: ask, usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }; },
  });
  await readSse(res);
  assert.equal(gated, 0);
  assert.equal(generated, 1);
});

test("a workspace the spend gate refuses is never gated, so TypeSafe is not called", async () => {
  const refused = await runWithTenant({ tenantId: "tenant-a" }, () => gateBriefWithJev("We need a video.", {
    env,
    fetcher: (async () => { throw new Error("must not call"); }) as typeof fetch,
    spendGate: async () => { throw new Error("refused by the spend gate"); },
  }));
  assert.equal(refused, null);
});

test('"all" gates every workspace and the public estimator, and "*" stays off', async () => {
  const fetcher = jevAnswering({ deliverables_unclear: 0.95, filming_duration_unclear: 0.1 });
  const all = { ...env, PE_JEV_REVIEW_TENANT_IDS: "all" };
  const other = await runWithTenant({ tenantId: "tenant-zzz" }, () => gateBriefWithJev("We need a video.", { env: all, fetcher, spendGate: allowSpend }));
  assert.ok(other);
  const noWorkspace = await gateBriefWithJev("We need a video.", { env: all, fetcher, spendGate: allowSpend });
  assert.ok(noWorkspace);
  const star = await gateBriefWithJev("We need a video.", {
    spendGate: allowSpend,
    env: { ...env, PE_JEV_REVIEW_TENANT_IDS: "*" },
    fetcher: (async () => { throw new Error("must not call"); }) as typeof fetch,
  });
  assert.equal(star, null);
});
