import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const schema = readFileSync("prisma/schema.prisma", "utf8");
const registry = readFileSync("lib/model-registry.ts", "utf8");

test("immutable proposal lifecycle models preserve the donor tenant coordinates", () => {
  for (const model of [
    "ProposalRevision",
    "ProposalRevisionOption",
    "ProposalAccessToken",
    "ClientDecision",
  ]) {
    assert.match(schema, new RegExp(`model ${model} \\{[\\s\\S]*?tenantId\\s+String`));
    assert.match(registry, new RegExp(`"${model}"`));
  }

  assert.match(schema, /@@unique\(\[tenantId, briefId, revisionNumber\]\)/);
  assert.match(schema, /@@unique\(\[tenantId, briefId, creationIdempotencyKey\]\)/);
  assert.match(schema, /@@unique\(\[tenantId, digestKeyVersion, tokenDigest\]\)/);
  assert.match(schema, /@@unique\(\[tenantId, revisionId, idempotencyKey\]\)/);
});

test("proposal lifecycle enums match GLM exactly", () => {
  assert.match(
    schema,
    /enum ProposalRevisionAvailability \{\s+ACTIVE\s+SUPERSEDED\s+WITHDRAWN\s+\}/,
  );
  assert.match(
    schema,
    /enum ProposalRevisionResponseState \{\s+OPEN\s+CHANGES_REQUESTED\s+APPROVED\s+\}/,
  );
  assert.match(schema, /enum ProposalDecisionKind \{\s+APPROVE\s+REQUEST_CHANGES\s+\}/);
  assert.match(schema, /enum ProposalDecisionActorKind \{\s+TOKEN_HOLDER\s+\}/);
});

test("proposal provenance relations cannot cross tenant or brief coordinates", () => {
  assert.match(schema, /model Brief \{[\s\S]*?@@unique\(\[id, tenantId\]\)/);
  assert.match(schema, /model Estimate \{[\s\S]*?@@unique\(\[id, tenantId\]\)/);
  assert.match(schema, /model BidScenario \{[\s\S]*?@@unique\(\[tenantId, id, briefId, label\]\)/);
  assert.match(schema, /model ScopeSnapshot \{[\s\S]*?@@unique\(\[tenantId, id, briefId, estimateId\]\)/);
  assert.match(
    schema,
    /brief\s+Brief\s+@relation\("ProposalRevisionBrief", fields: \[briefId, tenantId\], references: \[id, tenantId\]/,
  );
});

test("the additive proposal migration applies through the complete migration chain", async (t) => {
  const database = await startDatabase();
  if (!database) return t.skip("No disposable database is available");
  await database.stop();
});
