import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const RUNTIME_FILES = [
  "app/api/estimates/[id]/duplicate/route.ts",
  "app/app/estimates/EstimateBuilder.tsx",
  "app/app/production/projects/new/NewProjectForm.tsx",
  "app/app/project-engine/new/page.tsx",
  "components/admin/EmailCompose.tsx",
  "lib/intake-document-extraction.ts",
  "lib/intake-types.ts",
  "lib/project-engine-estimate-guardrails.ts",
  "lib/scope-estimate-generation.ts",
  "lib/scope-intelligence-production.ts",
] as const;

const FORBIDDEN_ACTIVE_LITERAL =
  /Joey Arcisz|assigned GLM crew|GLM engaged|GLM-supplied|GLM's Project Engine|GLM-driven project|useState\("DFW"\)|\?\? "DFW"|`GLM-\$\{year\}`/;

// Client names are read from an optional file under /data, which stays out of
// the public copy of the repository.
const PRIVATE_CLIENT_TERMS_FILE = path.join(process.cwd(), "data/private-client-terms.json");
const PRIVATE_CLIENT_TERMS: string[] = existsSync(PRIVATE_CLIENT_TERMS_FILE)
  ? JSON.parse(readFileSync(PRIVATE_CLIENT_TERMS_FILE, "utf8"))
  : [];

test("tenant runtime paths contain no founder, client, donor sender, or hidden-market defaults", () => {
  for (const file of RUNTIME_FILES) {
    const source = readFileSync(path.join(process.cwd(), file), "utf8");
    assert.doesNotMatch(source, FORBIDDEN_ACTIVE_LITERAL, file);
    for (const term of PRIVATE_CLIENT_TERMS) {
      assert.ok(!source.includes(term), `${file} names a private client`);
    }
  }
});
