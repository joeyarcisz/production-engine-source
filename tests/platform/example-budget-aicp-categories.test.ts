/**
 * BudgetLineItem.category is an AICP rollup code, not a name.
 *
 * Every surface that reads a budget groups by AICP_CATEGORIES and filters
 * `item.category === cat.code`: the producer's Budget tab, budgetSummary, and
 * buildSharedBudgetView behind the client's share link. A row whose category is
 * not one of those codes belongs to no section and is counted in no total. It
 * does not error and it does not warn; the money simply is not there.
 *
 * Both budget import routes already guard this, one with a Zod enum of A to I
 * and the other by mapping through CATEGORY_MAP. lib/example-project-seed.ts
 * writes through Prisma and met neither, so it wrote readable names and the
 * guided example's budget held $117,550 that no screen would show: an empty
 * Budget tab reading $0.00 beside a project header reading $162,000, and a
 * share link telling the client "This budget has no line items yet".
 *
 * The seed is the one writer with no schema or validator standing behind it,
 * which is why the guard lives here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AICP_CATEGORIES } from "../../lib/production-types";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SEED = readFileSync(path.join(ROOT, "lib/example-project-seed.ts"), "utf8");

// Set<string>, not Set of the nine literals: AICP_CATEGORIES is `as const`,
// so an inferred Set narrows to those codes and rejects the arbitrary
// strings this is here to test. The point is to ask whether a seeded
// category is a member, which requires accepting non-members as input.
const VALID_CODES = new Set<string>(AICP_CATEGORIES.map((c) => c.code));

/** The category column of each row in the seed's `budgetLines` table. */
function seededBudgetCategories(): string[] {
  const block = SEED.match(/const budgetLines = \[([\s\S]*?)\] as const;/);
  assert.ok(block, "budgetLines not found in lib/example-project-seed.ts");
  // Each row is ["key", "category", "description", rate, actual].
  const rows = [...block![1].matchAll(/\[\s*"([^"]*)"\s*,\s*"([^"]*)"/g)];
  assert.ok(
    rows.length >= 5,
    `parsed ${rows.length} budget lines; the parse broke and every assertion below would pass vacuously`,
  );
  return rows.map((m) => m[2]);
}

test("the guided example's budget lines carry AICP codes, so they are visible and counted", () => {
  const bad = seededBudgetCategories().filter((c) => !VALID_CODES.has(c));
  assert.deepEqual(
    bad,
    [],
    `lib/example-project-seed.ts writes budget categories that are not AICP codes: ${bad
      .map((c) => JSON.stringify(c))
      .join(", ")}. ` +
      `Valid codes are ${[...VALID_CODES].join(", ")}. A line in any other ` +
      "category is in no section and in no total, so the example budget reads $0.00.",
  );
});

test("the reseed repairs a workspace that already holds the wrong category", () => {
  // The upsert's update branch is what reaches a workspace that already exists.
  // Correcting only the create branch fixes new signups and leaves every
  // current workspace showing the empty budget, which is the same trap the
  // example copy fix hit before it shipped a backfill alongside it.
  const upsert = SEED.match(
    /prisma\.budgetLineItem\.upsert\(\{[\s\S]*?\}\);/,
  );
  assert.ok(upsert, "the budgetLineItem upsert was not found");
  const update = upsert![0].match(/update:\s*\{([^}]*)\}/);
  assert.ok(update, "the budgetLineItem upsert has no update branch");
  assert.match(
    update![1],
    /\bcategory\b/,
    "the update branch does not re-assert category, so running the reseed " +
      "script against an existing workspace leaves its example budget invisible",
  );
});
