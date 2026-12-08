/** JEV retrieval judgments. Fake fetch only: nothing here reaches JEV or a model. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { classifyQueryWithJev, rerankWithJev } from "../../lib/jev-retrieval";

const env = { PE_JEV_REVIEW_ENABLED: "true", PE_JEV_REVIEW_TENANT_IDS: "all", TYPESAFE_API_KEY: "synthetic-key" };

/** Answers each question from `score(id, request)`, and records every request. */
function fakeJev(score: (id: string) => number, requests: Array<{ questions: Record<string, unknown>; state: { candidate: unknown } }> = []): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body));
    requests.push(request);
    return Response.json({
      model: "jev-1.13.0",
      answers: Object.fromEntries(Object.keys(request.questions).map((id) => [id, { type: "noul", noul: score(id) }])),
    });
  }) as typeof fetch;
}

test("classifier keeps the likely values on every axis, in batches of at most 12", async () => {
  const requests: Array<{ questions: Record<string, unknown>; state: { candidate: unknown } }> = [];
  const likely = new Set(["department_camera", "format_motion", "market_DFW", "topic_commercial"]);
  const taxonomy = await classifyQueryWithJev("Two-day commercial in Dallas", {
    env,
    fetcher: fakeJev((id) => (likely.has(id) ? 0.9 : 0.1), requests),
  });
  assert.deepEqual(taxonomy, { department: ["camera"], format: ["motion"], market: ["DFW"], topic: ["commercial"] });
  assert.ok(requests.every((r) => Object.keys(r.questions).length <= 12));
  assert.equal(requests.reduce((n, r) => n + Object.keys(r.questions).length, 0), 25);
});

test("classifier throws when JEV is off, so retrieval falls back to no boost", async () => {
  await assert.rejects(
    classifyQueryWithJev("q", { env: { ...env, PE_JEV_REVIEW_ENABLED: "false" }, fetcher: fakeJev(() => 1) }),
    /unavailable/,
  );
});

test("reranker keeps the five most relevant, boost order breaking ties", async () => {
  const candidates = Array.from({ length: 8 }, (_, i) => ({ id: `k${i}`, snippet: `chunk ${i}` }));
  const scores: Record<string, number> = { c0: 0.2, c1: 0.9, c2: 0.5, c3: 0.9, c4: 0.1, c5: 0.8, c6: 0.5, c7: 0.3 };
  const ids = await rerankWithJev("q", { department: [], format: [], market: [], topic: [] }, candidates, {
    env,
    fetcher: fakeJev((id) => scores[id]),
  });
  assert.deepEqual(ids, ["k1", "k3", "k5", "k2", "k6"]);
});

test("reranker returns null when JEV is unavailable, so boost order stands", async () => {
  const down = (async () => new Response("down", { status: 503 })) as typeof fetch;
  assert.equal(await rerankWithJev("q", { department: [], format: [], market: [], topic: [] }, [{ id: "a", snippet: "s" }], { env, fetcher: down }), null);
});
