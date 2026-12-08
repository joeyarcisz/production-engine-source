import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { filesContaining } from "./source-tree";

/**
 * A comment that names a file in this tree has to name one that exists.
 *
 * This is the same rule the CLONE-NOTE ledger already enforces for a narrower
 * case, and for the reason recorded there: a missing feature gets found, a
 * false explanation stops the search. Two had gone stale.
 *
 * lib/scope-estimate-generation.ts pointed at lib/ai/retry.ts, which was moved
 * to lib/model-gateway-retry.ts precisely because the public marketing
 * estimator may not reach lib/ai/ in its import closure. A reader following the
 * comment would have gone looking inside the boundary the move exists to keep.
 *
 * lib/crew-sourcing.ts described itself as built alongside lib/crew-suggest.ts
 * and as leaving a `suggestCrew` function alone. Neither is in this tree; the
 * thinner ranking lives inline in GET /api/people/crew/suggest.
 *
 * References that clearly point at the donor repository are fine and are
 * excluded below. They are the whole point of the porting notes.
 */

/**
 * A sentence that already tells the reader the path is not ours.
 *
 * Two shapes are legitimate and must not be flagged. A donor reference is the
 * point of the porting notes, and a historical one records a rename that a
 * reader may still meet in old commits (lib/tenant-gate.ts says "Was
 * lib/clerk-tenant.ts until Clerk was replaced by native auth"). What is not
 * legitimate is present tense: a comment saying behaviour lives at a path,
 * when nothing is there.
 */
const EXCUSED = /(GLM Admin|gearedlikeamachine|donor|\bwas\b|\bused to\b|not a file)/i;

function candidateFiles(): string[] {
  return filesContaining(["app", "lib", "components"], [".ts", ".tsx"], "lib/");
}

const PATH_IN_TEXT = /\blib\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\.tsx?/g;

test("no comment points a reader at a module that is not here", () => {
  const broken: string[] = [];

  for (const file of candidateFiles()) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      // Comment text only. An import specifier is resolved by the compiler and
      // is not this test's business.
      const comment = /^\s*(?:\/\/|\*|\/\*)/.test(line);
      if (!comment) return;
      if (EXCUSED.test(line)) return;
      for (const match of line.match(PATH_IN_TEXT) ?? []) {
        if (!existsSync(match)) {
          broken.push(`${file}:${index + 1} names ${match}`);
        }
      }
    });
  }

  assert.deepEqual(broken, [], broken.join("\n"));
});

test("crew rate columns are documented as the cents they hold", () => {
  const source = readFileSync("lib/crew-sourcing.ts", "utf8");
  assert.doesNotMatch(
    source,
    /dayRate[A-Za-z*]*\s*(?:are|is)\s+WHOLE DOLLARS/i,
    "these columns hold cents; a reader acting on a whole-dollars note shows or compares a rate at 100x",
  );
  assert.match(
    source,
    /INTEGER CENTS/,
    "the units of a money column are worth stating outright in the file that ranks on them",
  );
});
