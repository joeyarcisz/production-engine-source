import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("scope persistence uses the shared finalizer without synthetic range forcing", () => {
  const source = [
    read("lib/scope-estimate-generation.ts"),
    read("lib/scenario-estimate-reconciliation.ts"),
    read("lib/project-engine-estimate-guardrails.ts"),
  ].join("\n");

  assert.match(source, /finalizeEstimateIntegrity/);
  assert.doesNotMatch(source, /reconcileScenarioEstimateDataToTargetRange/);
  assert.doesNotMatch(source, /Scenario Package Range Adjustment/);
  assert.doesNotMatch(source, /Scenario Scope Protection Reserve/);
  assert.doesNotMatch(source, /SELECTED SCENARIO TARGET RANGE/);
  assert.doesNotMatch(source, /JOEY_PATTERN/);
});

test("all three paid-beta estimator routes have no legacy flag bypass", () => {
  const routes = [
    "app/api/app/estimates/ai/route.ts",
    "app/api/estimates/ai-panel/route.ts",
    "app/api/estimates/ai/route.ts",
  ].map(read);
  for (const route of routes) {
    assert.match(route, /respondWithEstimatorGeneration/);
    assert.doesNotMatch(route, /ESTIMATOR_PARALLEL_PATHS/);
    assert.doesNotMatch(route, /streamText\s*\(/);
  }
});

test("authenticated persistence is required while public and analytics effects are best effort", () => {
  const authenticated = read("app/api/app/estimates/ai/route.ts");
  const admin = read("app/api/estimates/ai-panel/route.ts");
  const publicRoute = read("app/api/estimates/ai/route.ts");

  assert.match(authenticated, /sideEffectPolicy:\s*"required"/);
  assert.match(authenticated, /if\s*\(!generated\)\s*\{\s*throw new Error/);
  assert.match(admin, /sideEffectPolicy:\s*"best_effort"/);
  assert.match(publicRoute, /sideEffectPolicy:\s*"best_effort"/);
});
