import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { proposalUrl, resolveProductOrigin } from "../../lib/prod-co-bid/approval-links";

const read = (path: string) => readFileSync(path, "utf8");

test("proposal revision route preserves donor authority and idempotency responses", () => {
  const route = read("app/api/prod-co-bid/briefs/[id]/proposal-revisions/route.ts");
  assert.match(route, /requireProductApiUser\(\)/);
  assert.match(route, /auth\.accessibleProjectIds !== null/);
  assert.match(route, /currentProductOrigin\(\)/);
  assert.match(route, /createProposalRevision/);
  assert.match(route, /status: result\.replayed \? 200 : 201/);
});

test("public proposal decision route is host-gated and fail-closed", () => {
  const route = read("app/api/prod-co-bid/public/proposals/[token]/decisions/route.ts");
  assert.match(route, /currentHostServesProduct\(\)/);
  assert.match(route, /recordProposalDecision/);
  assert.match(route, /status: decision\.replayed \? 200 : 201/);
  assert.match(route, /return NextResponse\.json\(\{ error: "Not found" \}, \{ status: 404 \}\)/);
});

test("product origins are exact-match configured hosts, never arbitrary headers", () => {
  const env = { PROD_CO_BID_HOSTS: "bid.example.test,localhost:3000" } as unknown as NodeJS.ProcessEnv;
  assert.equal(resolveProductOrigin("bid.example.test", env), "https://bid.example.test");
  assert.equal(resolveProductOrigin("localhost:3000", env), "http://localhost:3000");
  assert.equal(resolveProductOrigin("evil.example.test", env), null);
  assert.equal(resolveProductOrigin("bid.example.test.evil.test", env), null);
  assert.equal(proposalUrl("ppr_1_token", "https://bid.example.test/path"), "https://bid.example.test/proposal/ppr_1_token");
});

test("proposal sealing reads Production Engine cents without dollar round-trips", () => {
  const service = read("lib/prod-co-bid/proposal-revision.ts");
  assert.match(service, /line\.unitRateCents/);
  assert.match(service, /line\.lineTotalCents/);
  assert.match(service, /estimate\.totalCents/);
  assert.match(service, /scenario\.totalCents/);
  assert.match(service, /computeLineTotalCents/);
  assert.doesNotMatch(service, /Number\(estimate\.total\)/);
  assert.doesNotMatch(service, /Number\(scenario\.total\)/);
});
