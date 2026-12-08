import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareSearchCandidates, mergeSearchMatches, sanitizeSearchText, parseJevScores } from "../../lib/search/jev-contract";

test("semantic matches supplement literal matches, with literal matches first", () => {
  const rows = [{ id: "literal" }, { id: "meaning" }, { id: "unrelated" }];
  assert.deepEqual(mergeSearchMatches(rows, row => row.id, row => row.id === "literal", { meaning: 0.67, unrelated: 0.2 }).map(row => row.id), ["literal", "meaning"]);
  assert.deepEqual(mergeSearchMatches(rows, row => row.id, row => row.id === "literal", {}).map(row => row.id), ["literal"]);
});

test("metadata is bounded, deduplicated and does not carry arbitrary row fields", () => {
  const rows = Array.from({ length: 205 }, (_, i) => ({ id: String(i), title: `Record ${i}`, description: "x".repeat(1000), secret: "never transmit" }));
  const prepared = prepareSearchCandidates(rows, "Record 204");
  assert.equal(prepared.length, 200);
  assert.equal(prepared[0].id, "204");
  assert.equal(prepared[0].description.length, 320);
  assert.equal("secret" in prepared[0], false);
  assert.equal(prepareSearchCandidates([{ id: "a", title: "A" }, { id: "a", title: "B" }], "a").length, 1);
});

test("obvious credentials and contact details are not sent", () => {
  assert.equal(sanitizeSearchText("Bearer abcdefghijklmnop"), "");
  assert.equal(sanitizeSearchText("password=supersecretpassword"), "");
  assert.equal(sanitizeSearchText("Ask jane@example.com or 214-555-0123"), "Ask [email] or [phone]");
  assert.equal(sanitizeSearchText("Grip package $1,250/day, 500 USD, 800/day, budget: 20000"), "Grip package [amount]/day, [amount], [rate], budget [amount]");
});

test("provider answers must match exact opaque IDs and probability bounds", () => {
  assert.deepEqual(parseJevScores({ model: "jev-1.13.0", answers: { c0: { type: "noul", noul: 0.92 } } }, [{ id: "private-id", title: "Title", description: "" }]), { "private-id": 0.92 });
  for (const answers of [{ c0: { type: "noul", noul: 2 } }, { injected: { type: "noul", noul: 1 } }, {}]) {
    assert.throws(() => parseJevScores({ model: "jev-1.13.0", answers }, [{ id: "a", title: "A", description: "" }]));
  }
});

import { scoreSearchCandidates } from "../../lib/search/jev-search";
import { withTenant } from "../../lib/tenant-context";
import type { assertAiSpendAllowed } from "../../lib/ai/spend-guard";

const testEnv = { PE_JEV_SEARCH_ENABLED: "true", TYPESAFE_API_KEY: "test-only-key" };
const testGate = (async () => ({ bucket: "COMP" })) as unknown as typeof assertAiSpendAllowed;

test("real adapter batches at most 200 candidates and meters each call", async () => {
  let calls = 0;
  let metered = 0;
  const rows = Array.from({ length: 205 }, (_, i) => ({ id: `private-${i}`, title: `Lighting ${i}`, description: "Lighting for sets" }));
  const result = await withTenant({ tenantId: "test-tenant", userId: "test-user" }, () => scoreSearchCandidates("lighting", rows, {
    env: testEnv, spendGate: testGate,
    rateGuard: async key => { assert.equal(key, "jev-search:test-tenant:test-user"); return { blocked: false }; },
    meter: async (_bucket, usage) => { metered++; assert.equal(usage.inputTokens, 10); return 0; },
    fetcher: async (_url, init) => {
      calls++;
      const request = JSON.parse(String(init?.body));
      assert.equal(String(init?.body).includes("private-"), false);
      assert.equal(Object.keys(request.questions).length, 50);
      assert.equal(init?.redirect, "error");
      return Response.json({ model: "jev-1.13.0", answers: Object.fromEntries(Object.keys(request.questions).map(id => [id, { type: "noul", noul: 0.95 }])), usage: { input_tokens: 10, output_tokens: 0 } });
    },
  }));
  assert.equal(calls, 4);
  assert.equal(metered, 4);
  assert.equal(Object.keys(result).length, 200);
});

test("no context, disabled search and refused spend make no outbound call", async () => {
  let called = false;
  const options = { env: testEnv, spendGate: testGate, rateGuard: async () => ({ blocked: false as const }), meter: async () => 0, fetcher: async () => { called = true; throw new Error("must not call"); } };
  assert.deepEqual(await scoreSearchCandidates("camera", [{ id: "a", title: "Camera" }], options), {});
  await withTenant({ tenantId: "tenant" }, async () => {
    assert.deepEqual(await scoreSearchCandidates("camera", [{ id: "a", title: "Camera" }], { ...options, env: {} }), {});
    assert.deepEqual(await scoreSearchCandidates("camera", [{ id: "a", title: "Camera" }], { ...options, spendGate: async () => { throw new Error("budget"); } }), {});
  });
  assert.equal(called, false);
});

test("network, malformed scores and non-OK responses fall back and account for attempted calls", async () => {
  for (const fetcher of [async () => { throw new Error("network"); }, async () => Response.json({ error: "upstream" }, { status: 429 }), async () => Response.json({ model: "jev-1.13.0", answers: { c0: { type: "noul", noul: 99 } } })]) {
    let metered = 0;
    const scores = await withTenant({ tenantId: "tenant" }, () => scoreSearchCandidates("camera", [{ id: "a", title: "Camera" }], {
      env: testEnv, spendGate: testGate, rateGuard: async () => ({ blocked: false }), fetcher,
      meter: async (_bucket, usage) => { metered++; assert.ok(usage.outputTokens > 0); return 0; },
    }));
    assert.deepEqual(scores, {});
    assert.equal(metered, 1);
  }
});


test("missing usage estimates both directions and cancelled requests make no provider call", async () => {
  let calls = 0;
  const options = {
    env: testEnv, spendGate: testGate, rateGuard: async () => ({ blocked: false as const }),
    meter: async (_bucket: unknown, usage: { inputTokens: number; outputTokens: number }) => {
      assert.ok(usage.inputTokens > 0);
      assert.ok(usage.outputTokens > 0);
      return 0;
    },
    fetcher: async () => { calls++; return Response.json({ model: "jev-1.13.0", answers: { c0: { type: "noul", noul: 0.9 } } }); },
  };
  await withTenant({ tenantId: "tenant" }, async () => {
    const rows = [{ id: "a", title: "Camera" }];
    assert.deepEqual(await scoreSearchCandidates("camera", rows, options), { a: 0.9 });
    assert.deepEqual(await scoreSearchCandidates("camera", rows, { ...options, signal: AbortSignal.abort() }), {});
  });
  assert.equal(calls, 1);
});
