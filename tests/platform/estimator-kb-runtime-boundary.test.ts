import { test } from "node:test";
import assert from "node:assert/strict";

import {
  getEstimatorContext,
  TENANT_KNOWLEDGE_RUNTIME_STATE,
  TenantKnowledgeRetrievalUnavailableError,
} from "../../lib/estimator-kb";
import { buildScopeIntelligenceContext } from "../../lib/scope-intelligence-context";
import { buildScopeProductionRatesContext } from "../../lib/scope-production-rates-context";

test("tenant runtime leaves the unreviewed estimator baseline disabled", async () => {
  assert.equal(TENANT_KNOWLEDGE_RUNTIME_STATE, "disabled_unreviewed_corpus");
  assert.equal(await getEstimatorContext("commercial shoot"), "");
});

test("private retrieval rejects before embedding or SQL", async () => {
  await assert.rejects(
    getEstimatorContext("tenant marker", 1000, {
      includePrivate: true,
      privateTenantId: "tenant-a",
      privateTopK: 8,
    }),
    (error: unknown) => {
      assert.ok(error instanceof TenantKnowledgeRetrievalUnavailableError);
      assert.equal(error.code, "TENANT_KNOWLEDGE_RETRIEVAL_UNAVAILABLE");
      return true;
    },
  );
});

test("scope intelligence and production rates return no tenant-runtime context", async () => {
  assert.equal(
    await buildScopeIntelligenceContext({
      query: "confidential client marker",
      profile: "estimator_risk_screen",
      route: "test",
    }),
    "",
  );
  assert.equal(
    await buildScopeProductionRatesContext({
      query: "GLM historical rate marker",
      profile: "estimate_sanity_check",
      route: "test",
    }),
    "",
  );
});
