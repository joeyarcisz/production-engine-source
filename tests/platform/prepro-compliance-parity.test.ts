import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("global COI and permit queues retain donor tables and project drill-down", () => {
  for (const file of ["app/app/pre-pro/coi/page.tsx", "app/app/pre-pro/permits/page.tsx"]) {
    const source = read(file);
    assert.match(source, /runPageInTenantScope/);
    assert.match(source, /border-card-border/);
    assert.match(source, /\/app\/production\/projects|projectId=/);
    assert.doesNotMatch(source, /["'`]\/admin\//);
  }
});
