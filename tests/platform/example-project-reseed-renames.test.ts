/**
 * THE RESEED MUST RENAME THE EXAMPLE PROJECT, NOT DUPLICATE IT.
 *
 * This file used to also assert that the seeded copy carries no em dash. The
 * de-GLM gate now scans `.ts` with comments stripped, so it owns that rule for
 * these two modules and for every other one, and repeating it here would give
 * the same rule two owners that can disagree.
 *
 * What the gate cannot see is the invariant that made correcting the copy safe.
 * `EXAMPLE_PROJECT_TITLE` is written into a row that every workspace already
 * has. The upsert keys on the deterministic example id and re-asserts the name
 * on update, so changing the string renames the existing project. Had it keyed
 * on the title, the first copy fix would have left a second example project in
 * every workspace, and nothing would have said so.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { EXAMPLE_PROJECT_TITLE } from "../../lib/example-project";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/** Source with block and line comments removed. */
function code(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
}

test("the example project title is renamed, not duplicated, by a reseed", () => {
  assert.doesNotMatch(EXAMPLE_PROJECT_TITLE, /\u2014/);
  // The upsert keys on the deterministic example id, so changing this string
  // renames the existing row. Keying on the title would have created a second
  // project in every workspace the first time the copy was corrected.
  const seed = code("lib/example-project-seed.ts");
  assert.match(seed, /where: \{ id: exampleId\(EXAMPLE_PROJECT_KEY\) \}/);
  assert.match(seed, /update: \{[\s\S]*?name: EXAMPLE_PROJECT_TITLE/);
});
