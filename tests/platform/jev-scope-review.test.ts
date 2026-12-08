import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ScopePacketView from "../../components/admin/ScopePacketView";
import { estimateReviewRisks } from "../../lib/project-engine/estimate-review-warnings";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runWithTenant } from "../../lib/tenant-context";
import { reviewScopeWithJev, reviewEstimateScopeWithJev, mergeScopeReviewWarnings, JEV_QUESTIONS } from "../../lib/ai/jev-scope-review";

const env = { PE_JEV_REVIEW_ENABLED: "true", PE_JEV_REVIEW_TENANT_IDS: "tenant-a", TYPESAFE_API_KEY: "synthetic-key" };
const input = { sourceText: "Film a one-day interview. Deliver one 60-second film.", candidate: { summary: "One-day interview", assumptions: ["One revision"] } };
const payload = () => ({ model: "jev-1.13.0", answers: Object.fromEntries(Object.keys(JEV_QUESTIONS).map(key => [key, { type: "noul", noul: 0.1 }])) });
// The spend gate needs a database; these tests are about JEV, so it allows.
const allowSpend = async () => undefined;
const refuseSpend = async () => { throw new Error("refused by the spend gate"); };
const call = (fetcher: typeof fetch, configuration = env, value = input) => runWithTenant({ tenantId: "tenant-a" }, () => reviewScopeWithJev(value, { env: configuration, fetcher, spendGate: allowSpend }));
const unused = (async () => { throw new Error("must not call"); }) as typeof fetch;

test("disabled, missing context and other tenants never call TypeSafe", async () => {
  assert.equal((await reviewScopeWithJev(input, { env, fetcher: unused, spendGate: allowSpend })).status, "disabled");
  assert.equal((await call(unused, { ...env, PE_JEV_REVIEW_ENABLED: "false" })).status, "disabled");
  assert.equal((await call(unused, { ...env, PE_JEV_REVIEW_TENANT_IDS: "tenant-ab" })).status, "disabled");
  assert.equal((await call(unused, { ...env, PE_JEV_REVIEW_TENANT_IDS: "*" })).status, "disabled");
});

test("a workspace the spend gate refuses never calls TypeSafe", async () => {
  const refused = await runWithTenant({ tenantId: "tenant-a" }, () => reviewScopeWithJev(input, { env, fetcher: unused, spendGate: refuseSpend }));
  assert.equal(refused.status, "disabled");
  const estimate = { paths: {}, assumptions: [], warnings: [] as string[] };
  await runWithTenant({ tenantId: "tenant-a" }, () => reviewEstimateScopeWithJev(estimate as never, input.sourceText, { env, fetcher: unused, spendGate: refuseSpend }));
  assert.deepEqual(estimate.warnings, []);
});

test("valid review uses fixed endpoint, no redirects and a timeout, maps only fixed warnings", async () => {
  let calls = 0;
  const result = await call((async (url, init) => {
    calls++;
    assert.equal(url, "https://api.typesafe.ai/v1/systemone");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    const request = JSON.parse(String(init?.body));
    assert.equal(request.model, "jev-1.13.0");
    assert.deepEqual(request.questions, JEV_QUESTIONS);
    const response = payload();
    response.answers.deliverables_unclear.noul = 0.9;
    return Response.json(response);
  }) as typeof fetch);
  assert.equal(calls, 1);
  assert.equal(result.status, "reviewed");
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /deliverable/);
  assert.deepEqual(input.candidate.assumptions, ["One revision"]);
});

test("missing key, network failure and HTTP errors are unavailable without exposing errors", async () => {
  const noKey = await call(unused, { ...env, TYPESAFE_API_KEY: "" });
  assert.equal(noKey.status, "unavailable");
  for (const fetcher of [
    (async () => { throw new Error("private provider detail"); }) as typeof fetch,
    (async () => new Response("private provider detail", { status: 429 })) as typeof fetch,
  ]) {
    const result = await call(fetcher);
    assert.equal(result.status, "unavailable");
    assert.doesNotMatch(JSON.stringify(result), /private provider detail/);
    assert.match(result.warnings[0], /unavailable/);
  }
});

test("malformed or mismatched typed responses never become successful reviews", async () => {
  for (const mutate of [
    (p: ReturnType<typeof payload>) => { p.model = "other-model"; },
    (p: ReturnType<typeof payload>) => { delete p.answers.usage_unclear; },
    (p: ReturnType<typeof payload>) => { p.answers.usage_unclear.noul = 2; },
    (p: ReturnType<typeof payload>) => { p.answers.usage_unclear.type = "choice"; },
    (p: ReturnType<typeof payload>) => { p.answers.extra = { type: "noul", noul: 1 }; },
  ]) {
    const response = payload(); mutate(response);
    assert.equal((await call((async () => Response.json(response)) as typeof fetch)).status, "unavailable");
  }
  assert.equal((await call((async () => new Response("x".repeat(17000))) as typeof fetch)).status, "unavailable");
});

test("source contact details and URLs are redacted; oversized and credential-bearing inputs are not sent", async () => {
  await call((async (_url, init) => {
    const body = String(init?.body);
    assert.doesNotMatch(body, /alice@example.com|555.123.4567|private.example|18,000|1200|999|600 USD/);
    return Response.json(payload());
  }) as typeof fetch, env, { ...input, sourceText: "Email alice@example.com, call 555-123-4567. See https://private.example/file. Film an interview. Budget $18,000, DP 1200/day, rate: 999, fee 600 USD." });
  for (const sourceText of ["x".repeat(25000), "Authorization: Bearer synthetic-secret"]) {
    assert.equal((await call(unused, env, { ...input, sourceText })).status, "unavailable");
  }
});

test("warning merge preserves existing warnings and deduplicates review findings", () => {
  assert.deepEqual(mergeScopeReviewWarnings(["Existing", "Review"], { status: "reviewed", warnings: ["Review", "New"] }), ["Existing", "Review", "New"]);
  assert.deepEqual(mergeScopeReviewWarnings(["Existing"], { status: "disabled", warnings: [] }), ["Existing"]);
});

test("both requested screens are wired before persistence, public estimator included", () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const parse = read("lib/parse-brief.ts");
  assert.ok(parse.indexOf("await reviewScopeWithJev") < parse.indexOf("updates.parsedBrief ="));
  assert.match(parse, /parsed\.risks = mergeScopeReviewWarnings/);
  const scenario = read("lib/scope-estimate-generation.ts");
  assert.ok(scenario.indexOf("await reviewScopeWithJev") < scenario.indexOf("const notes ="));
  const generate = read("lib/estimator-generate.ts");
  assert.match(generate, /params\.reviewEstimate/);
  assert.match(read("app/api/app/estimates/ai/route.ts"), /reviewEstimate: reviewEstimateScopeWithJev/);
  assert.match(read("app/api/estimates/ai-panel/route.ts"), /reviewEstimate: reviewEstimateScopeWithJev/);
  assert.match(read("components/admin/AIEstimatePanel.tsx"), /api: "\/api\/estimates\/ai-panel"/);
  // Joey, 2026-09-23: JEV runs first on every AI surface, the public estimator included.
  assert.match(read("app/api/estimates/ai/route.ts"), /reviewEstimate: reviewEstimateScopeWithJev/);
  assert.match(read("app/api/estimates/ai/route.ts"), /gateBrief: \(sourceText\) => gateBriefWithJev\(sourceText\)/);
});


test("estimate review changes only warnings and does not send rates or line item records", async () => {
  const estimate = {
    paths: { right: { summary: "Proposed interview", crewShape: "Small crew", notIncluded: [], lineItems: [{ unitRate: 98765, name: "DP" }], total: 98765 } },
    assumptions: ["One revision"], warnings: ["Existing warning"],
  };
  const before = structuredClone(estimate);
  await runWithTenant({ tenantId: "tenant-a" }, () => reviewEstimateScopeWithJev(estimate, input.sourceText, {
    env,
    spendGate: allowSpend,
    fetcher: (async (_url, init) => {
      assert.doesNotMatch(String(init?.body), /98765|unitRate|lineItems/);
      const response = payload(); response.answers.unsupported_claims.noul = 0.7;
      return Response.json(response);
    }) as typeof fetch,
  }));
  assert.deepEqual(estimate.paths, before.paths);
  assert.deepEqual(estimate.assumptions, before.assumptions);
  assert.equal(estimate.warnings[0], "Existing warning");
  assert.equal(estimate.warnings.length, 2);
});

test("request timeout is an unavailable review rather than an endless generation", async () => {
  // Keep the process alive while AbortSignal.timeout's unref timer runs.
  const keepAlive = setTimeout(() => {}, 6000);
  try {
    const result = await call((async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new Error("timed out")), { once: true });
    })) as typeof fetch);
    assert.equal(result.status, "unavailable");
  } finally { clearTimeout(keepAlive); }
});


test("saved scenario review failures and findings reach the existing visible risk surface", () => {
  const risks = estimateReviewRisks([
    { label: "B", estimate: { notes: JSON.stringify({ warnings: ["Automated scope review was unavailable. Review the brief.", "Scope review: confirm deliverables", "Unrelated note", null] }) } },
    { label: "A", estimate: { notes: "invalid" } },
    { label: "C", estimate: { notes: "null" } },
  ]);
  assert.equal(risks.length, 2);
  assert.match(risks[0].text, /Scenario B: Automated scope review was unavailable/);
  assert.equal(risks[0].severity, "medium");
  const html = renderToStaticMarkup(createElement(ScopePacketView, { packet: {
    title: "Interview", summary: "One-day interview", market: "Dallas", projectType: "Interview",
    shootDays: 1, confidence: "medium", assumptions: [], exclusions: [], risks,
    deliverableMatrix: { rows: [] }, bidScenarios: [],
  } }));
  assert.match(html, /Scenario B: Automated scope review was unavailable/);
  const page = readFileSync(new URL("../../app/app/project-engine/briefs/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /risks: \[\.\.\.estimateReviewRisks\(brief.bidScenarios\)/);
});

test("filming duration and location findings are independent", async () => {
  const result = await call((async () => {
    const response = payload();
    response.answers.filming_duration_unclear = { type: "noul", noul: 0.9 };
    response.answers.filming_location_unclear = { type: "noul", noul: 0.1 };
    return Response.json(response);
  }) as typeof fetch);
  assert.equal(result.status, "reviewed");
  assert.deepEqual(result.warnings, ["Scope review: confirm the filming duration before sharing this draft."]);
});

test("a missing location does not claim the filming duration is also missing", async () => {
  const result = await call((async () => {
    const response = payload();
    response.answers.filming_duration_unclear = { type: "noul", noul: 0.1 };
    response.answers.filming_location_unclear = { type: "noul", noul: 0.9 };
    return Response.json(response);
  }) as typeof fetch);
  assert.equal(result.status, "reviewed");
  assert.deepEqual(result.warnings, ["Scope review: confirm the filming location before sharing this draft."]);
});
