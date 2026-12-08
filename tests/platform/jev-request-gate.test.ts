/** The shared JEV request gate. Fake fetch only. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { gateBriefWithJev, gateRequestWithJev, type JevGateOutcome, REQUEST_GATE_THRESHOLD } from "../../lib/jev-core";

const env = { PE_JEV_REVIEW_ENABLED: "true", PE_JEV_REVIEW_TENANT_IDS: "all", TYPESAFE_API_KEY: "synthetic-key" };
const purpose = "draft a video treatment from a project brief";

function fakeJev(p: Record<string, number>, asked: string[][] = []): typeof fetch {
  return (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body));
    asked.push(Object.keys(request.questions));
    return Response.json({
      model: "jev-1.13.0",
      answers: Object.fromEntries(Object.keys(request.questions).map((id) => [id, { type: "noul", noul: p[id] }])),
    });
  }) as typeof fetch;
}

test("a confident finding stops the request with a plain message", async () => {
  const gate = await gateRequestWithJev(
    { purpose, request: "What is the weather?", checks: ["off_topic", "too_vague"] },
    { env, fetcher: fakeJev({ off_topic: 0.97, too_vague: 0.9 }) },
  );
  assert.equal(gate.proceed, false);
  assert.equal(gate.proceed === false && gate.reason, "off_topic");
});

test("only the requested checks are asked, and below threshold proceeds", async () => {
  const asked: string[][] = [];
  const gate = await gateRequestWithJev(
    { purpose, request: "hi", checks: ["off_topic"] },
    { env, fetcher: fakeJev({ off_topic: REQUEST_GATE_THRESHOLD - 0.01 }, asked) },
  );
  assert.deepEqual(gate, { proceed: true });
  assert.deepEqual(asked, [["off_topic"]]);
});

test("JEV off, down, or no checks never blocks", async () => {
  const unused = (async () => { throw new Error("must not call"); }) as typeof fetch;
  assert.deepEqual(await gateRequestWithJev({ purpose, request: "x", checks: ["off_topic"] }, { env: { ...env, PE_JEV_REVIEW_ENABLED: "false" }, fetcher: unused }), { proceed: true });
  assert.deepEqual(await gateRequestWithJev({ purpose, request: "x", checks: [] }, { env, fetcher: unused }), { proceed: true });
  const down = (async () => new Response("down", { status: 503 })) as typeof fetch;
  assert.deepEqual(await gateRequestWithJev({ purpose, request: "x", checks: ["too_vague"] }, { env, fetcher: down }), { proceed: true });
});

test("every gate decision is recorded with scores, never the request text", async () => {
  const seen: JevGateOutcome[] = [];
  const recordGateOutcome = (o: JevGateOutcome) => seen.push(o);
  await gateRequestWithJev(
    { purpose, request: "What is the weather in client-secret-town?", checks: ["off_topic"] },
    { env, tenantId: "t1", recordGateOutcome, fetcher: fakeJev({ off_topic: 0.97 }) },
  );
  await gateRequestWithJev(
    { purpose, request: "a brand film", checks: ["off_topic"] },
    { env, recordGateOutcome, fetcher: fakeJev({ off_topic: 0.1 }) },
  );
  const down = (async () => new Response("down", { status: 503 })) as typeof fetch;
  await gateRequestWithJev({ purpose, request: "x", checks: ["too_vague"] }, { env, recordGateOutcome, fetcher: down });
  assert.deepEqual(seen.map((o) => [o.gate, o.status, o.proceed, o.reason, o.tenant_id]), [
    ["request", "ok", false, "off_topic", "t1"],
    ["request", "ok", true, null, undefined],
    ["request", "unavailable", true, null, undefined],
  ]);
  assert.deepEqual(seen[0].scores, { off_topic: 0.97 });
  assert.equal(seen[0].threshold, REQUEST_GATE_THRESHOLD);
  assert.ok(!JSON.stringify(seen).includes("weather"));
});

test("JEV off records nothing, and a throwing recorder never changes the decision", async () => {
  const seen: JevGateOutcome[] = [];
  await gateRequestWithJev(
    { purpose, request: "x", checks: ["off_topic"] },
    { env: { ...env, PE_JEV_REVIEW_ENABLED: "false" }, recordGateOutcome: (o) => seen.push(o) },
  );
  assert.equal(seen.length, 0);
  const gate = await gateRequestWithJev(
    { purpose, request: "What is the weather?", checks: ["off_topic"] },
    { env, recordGateOutcome: () => { throw new Error("boom"); }, fetcher: fakeJev({ off_topic: 0.97 }) },
  );
  assert.equal(gate.proceed, false);
});

test("the brief gate records its outcome too", async () => {
  const seen: JevGateOutcome[] = [];
  const ask = await gateBriefWithJev("Make something.", {
    env,
    recordGateOutcome: (o) => seen.push(o),
    fetcher: fakeJev({ deliverables_unclear: 0.95, filming_duration_unclear: 0.2 }),
  });
  assert.ok(ask);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].gate, "brief");
  assert.equal(seen[0].reason, "deliverables_unclear");
  assert.equal(seen[0].proceed, false);
});
