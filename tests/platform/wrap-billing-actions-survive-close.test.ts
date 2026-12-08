/**
 * A closed project's wrap page does not show "Could not load billing actions".
 *
 * Closing writes `deletedAt` to hide the row from lists (lib/wrap-access).
 * The wrap page survives that on purpose, but it rendered BillingActionsCard,
 * whose fetch of /financials filtered on `deletedAt: null` and answered 404,
 * so every closed project's wrap page carried an error card. Walked
 * 2026-09-06. The financials read now uses the wrap-safe lookup, and the
 * wrap page hides the actions card once the project is read-only, matching
 * the banner that says to reopen first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the financials read answers for a closed project", () => {
  const route = read("app/api/production/projects/[id]/financials/route.ts");
  assert.match(route, /const project = await getWrapProject\(id\);/);
  assert.doesNotMatch(route, /deletedAt: null/, "a read must not treat the list-hiding flag as authorization");
});

test("the wrap page hides billing actions once the project is closed", () => {
  const page = read("app/app/production/projects/[id]/wrap/page.tsx");
  assert.match(page, /\{!readOnly && <BillingActionsCard projectId=\{project\.id\} \/>\}/);
});
