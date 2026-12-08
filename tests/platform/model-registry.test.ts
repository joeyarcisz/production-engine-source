/**
 * lib/model-registry.ts ↔ prisma/schema.prisma consistency.
 *
 * The registry is the single source of truth the scoping extension consults.
 * This test enforces the launch-plan rule: "a business model not registered
 * fails a test". Every model in the schema must be classified exactly once,
 * every SCOPED model must physically carry a tenantId column, and the
 * registry must not hold stale names.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ROOT_MODELS, SCOPED_MODELS, PLATFORM_MODELS } from "../../lib/model-registry";

const schemaPath = path.join(process.cwd(), "prisma", "schema.prisma");
const schema = readFileSync(schemaPath, "utf8");

function schemaModels(): Map<string, string> {
  const models = new Map<string, string>();
  const re = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  for (let m = re.exec(schema); m; m = re.exec(schema)) {
    models.set(m[1], m[2]);
  }
  return models;
}

describe("model registry", () => {
  const models = schemaModels();

  test("schema parsing sanity: finds the S1 models", () => {
    for (const name of ["Tenant", "PlanTier", "StripeEvent", "Membership", "TenantConfig"]) {
      assert.ok(models.has(name), `expected model ${name} in schema`);
    }
  });

  test("every schema model is registered in exactly one classification", () => {
    for (const name of models.keys()) {
      const memberships = [
        ROOT_MODELS.has(name),
        SCOPED_MODELS.has(name),
        PLATFORM_MODELS.has(name),
      ].filter(Boolean).length;
      assert.equal(
        memberships,
        1,
        `model ${name} must be registered in exactly one of ROOT/SCOPED/PLATFORM (found ${memberships}). ` +
          `New business models default to SCOPED; PLATFORM requires a documented exemption.`
      );
    }
  });

  test("every SCOPED model carries a real tenantId column", () => {
    for (const name of SCOPED_MODELS) {
      const body = models.get(name);
      assert.ok(body, `SCOPED model ${name} is stale: not present in schema`);
      assert.match(
        body!,
        /^\s*tenantId\s+String/m,
        `SCOPED model ${name} must have a tenantId String column`
      );
    }
  });

  test("registry holds no stale names", () => {
    for (const name of [...ROOT_MODELS, ...SCOPED_MODELS, ...PLATFORM_MODELS]) {
      assert.ok(models.has(name), `registered model ${name} is not in the schema`);
    }
  });

  test("expected S1 classifications", () => {
    assert.ok(ROOT_MODELS.has("Tenant"));
    assert.ok(PLATFORM_MODELS.has("PlanTier"));
    assert.ok(PLATFORM_MODELS.has("StripeEvent"));
    assert.ok(SCOPED_MODELS.has("Membership"));
    assert.ok(SCOPED_MODELS.has("TenantConfig"));
  });
});
