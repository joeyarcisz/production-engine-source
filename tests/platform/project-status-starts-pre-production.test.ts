import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PROJECT_STATUSES, projectListStatus } from "../../lib/production-types";

/**
 * Won jobs were created with the spine status ACTIVE: the column default, and
 * what accepting an estimate, turning a brief into a project and approving a
 * client-options link wrote. The Projects list offers only the lifecycle
 * statuses, so an ACTIVE row's status menu fell back to its first entry,
 * showed "Pre-Production" without being it, could not be set to it, and was
 * left out of the Pre-Production count.
 */

const read = (path: string) => readFileSync(path, "utf8");
const code = (path: string) =>
  read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const MIGRATION = "prisma/migrations/20261016000000_project_status_pre_production/migration.sql";

test("a new project defaults to pre-production, and existing ACTIVE rows move", () => {
  assert.match(read("prisma/schema.prisma"), /status\s+ProjectStatus @default\(pre_production\)/);
  const sql = read(MIGRATION);
  assert.match(sql, /ALTER COLUMN "status" SET DEFAULT 'pre_production'/);
  assert.match(sql, /UPDATE "Project" SET "status" = 'pre_production' WHERE "status" = 'ACTIVE';/);
  assert.doesNotMatch(sql, /"updatedAt"/, "the list keeps its order");
});

test("every path that creates a won job writes pre-production", () => {
  for (const path of [
    "lib/estimate-response.ts",
    "app/api/scope-engine/briefs/[id]/promote/route.ts",
    "lib/approvals.ts",
  ]) {
    const source = code(path);
    assert.match(source, /status: "pre_production"/, path);
    assert.doesNotMatch(source, /status: "ACTIVE",\s*\n\s*phase:/, path);
  }
});

test("the list shows a leftover spine status as a status it can set", () => {
  const offered = new Set(PROJECT_STATUSES.map((status) => status.value));
  for (const spine of ["ACTIVE", "COMPLETE", "ARCHIVED"]) {
    assert.ok(offered.has(projectListStatus(spine)), spine);
  }
  assert.equal(projectListStatus("ACTIVE"), "pre_production");
  assert.equal(projectListStatus("COMPLETE"), "closed");
  assert.equal(projectListStatus("production"), "production");
  assert.match(code("app/app/production/projects/page.tsx"), /status: projectListStatus\(p\.status\)/);
});

test("the open-work readers still count a pre-production project", () => {
  assert.match(code("lib/on-set.ts"), /ON_SET_PROJECT_STATUSES[^=]*=\s*\[[^\]]*"pre_production"/);
  assert.match(code("lib/onboarding.ts"), /OPEN_PROJECT_STATUSES = \[[^\]]*"pre_production"/);
});
