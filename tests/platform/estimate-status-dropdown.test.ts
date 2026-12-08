/**
 * Live 2026-09-24: choosing Accepted in the status dropdown locked the
 * estimate with no project, no shoot dates and no estimate_accepted webhook,
 * unlike Accept · Create Project. A refused status change stayed on screen and
 * rode along with the next Save, and the dropdown read the version from state
 * instead of the ref every other write uses.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync("app/api/estimates/[id]/route.ts", "utf8");
const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const select = src.slice(src.indexOf('aria-label="Estimate status"') - 2000, src.indexOf('aria-label="Estimate status"'));

test("a plain status write cannot accept an estimate that has no project", () => {
  assert.match(
    route,
    /body\.status === "ACCEPTED" && existing\.status !== "ACCEPTED" && !existing\.projectId\) \{\s*return NextResponse\.json\(\s*\{ error: "Accept the estimate with Accept · Create Project/,
  );
});

test("Accepted in the dropdown runs the real accept flow", () => {
  assert.match(select, /if \(newStatus === "ACCEPTED" && !projectId\) \{\s*await handleConvertToProject\(\);\s*return;/);
});

test("a refused change reverts and every status write uses the version ref", () => {
  assert.match(select, /const previous = status;/);
  assert.match(select, /Could not change the status\."\)\)\) \{\s*setStatus\(previous\);/);
  assert.match(select, /version: baseVersionRef\.current/);
  assert.match(src, /body: JSON\.stringify\(\{ status: "SENT", version: baseVersionRef\.current \}\)/);
});
