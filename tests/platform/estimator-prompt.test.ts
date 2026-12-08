/**
 * lib/estimator-prompt.ts, de-hardcoded prompt builder (plan S9).
 *
 * The ~11k-token AICP rate corpus is preserved; tenant identity (company,
 * market, shoot-day standard) becomes an EstimatorProfile parameter. GLM/Joey
 * identity must no longer be emitted by ANY profile: the founder tenant gets
 * its identity from TenantConfig data like everyone else.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  buildEstimatorSystemPrompt,
  DEFAULT_ESTIMATOR_PROFILE,
  ESTIMATOR_SYSTEM_PROMPT,
} from "../../lib/estimator-prompt";
import { estimatorProfileFromTenantConfig } from "../../lib/tenant-config";

const FORBIDDEN_IDENTITY = /Geared Like A Machine|\bGLM\b|\bJoey\b/;

describe("default profile", () => {
  const prompt = buildEstimatorSystemPrompt();

  test("retains the rate corpus", () => {
    assert.ok(prompt.length > 30_000, `corpus should be intact (got ${prompt.length} chars)`);
    for (const marker of [
      "senior commercial production estimator",
      "SCOPE CALIBRATION",
      "CREW RATES",
      "CUTDOWN",
      "AICP",
      "STATE FILM INCENTIVES",
    ]) {
      assert.ok(prompt.includes(marker), `missing corpus marker: ${marker}`);
    }
  });

  test("emits no GLM/Joey identity", () => {
    assert.doesNotMatch(prompt, FORBIDDEN_IDENTITY);
  });

  test("uses a neutral default market while retaining honest rate provenance", () => {
    assert.ok(prompt.includes(`- Home market: ${DEFAULT_ESTIMATOR_PROFILE.homeMarket}`));
    assert.ok(prompt.includes("- Shoot day: 10 hours standard"));
    assert.ok(prompt.includes("MARKET NOTE"));
    assert.ok(prompt.includes("anchored to the DFW"));
  });

  test("does not inject private first-party job history into tenant generation", () => {
    assert.ok(!prompt.includes("FIRST-PARTY HISTORICAL JOB BANDS"));
    assert.ok(!prompt.includes("comparable closed jobs"));
  });

  test("back-compat const export equals the default build", () => {
    assert.equal(ESTIMATOR_SYSTEM_PROMPT, prompt);
  });
});

describe("tenant profiles", () => {
  const prompt = buildEstimatorSystemPrompt({
    companyName: "Acme Films",
    homeMarket: "Chicago, Illinois",
    standardShootHours: 12,
  });

  test("identity and defaults reflect the tenant", () => {
    assert.ok(
      prompt.includes("You work for Acme Films, a production company based in Chicago, Illinois")
    );
    assert.ok(prompt.includes("- Home market: Chicago, Illinois"));
    assert.ok(prompt.includes("- Shoot day: 12 hours standard"));
    assert.doesNotMatch(prompt, FORBIDDEN_IDENTITY);
  });

  test("non-DFW market gets the explicit rate-anchor disclaimer", () => {
    assert.ok(prompt.includes("MARKET NOTE"));
    assert.ok(/anchored to the DFW/.test(prompt));
    assert.ok(prompt.includes("Chicago, Illinois"));
  });

  test("partial profiles merge over the defaults", () => {
    const p = buildEstimatorSystemPrompt({ companyName: "Solo Co" });
    assert.ok(p.includes("You work for Solo Co"));
    assert.ok(p.includes(`- Home market: ${DEFAULT_ESTIMATOR_PROFILE.homeMarket}`));
  });
});

describe("estimatorProfileFromTenantConfig", () => {
  test("maps TenantConfig columns onto the profile", () => {
    const profile = estimatorProfileFromTenantConfig({
      companyName: "Acme Films",
      homeMarket: "Chicago, Illinois",
    });
    assert.equal(profile.companyName, "Acme Films");
    assert.equal(profile.homeMarket, "Chicago, Illinois");
    assert.equal(profile.standardShootHours, DEFAULT_ESTIMATOR_PROFILE.standardShootHours);
  });
});

describe("identity purge across estimator sources", () => {
  const files = ["lib/estimator-prompt.ts", "lib/estimator-tools.ts", "lib/estimator-kb.ts"];

  for (const file of files) {
    test(`${file} carries no GLM/Joey identity`, () => {
      const source = readFileSync(path.join(process.cwd(), file), "utf8");
      assert.doesNotMatch(source, FORBIDDEN_IDENTITY);
    });
  }
});
