/**
 * Live 2026-09-24: the estimates list turned a failed load into "No estimates
 * yet.", rows were click-only (no Tab, no Enter, no new tab), duplicating said
 * nothing, "Date" was really last edited, and there was no search.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/app/estimates/EstimateList.tsx", "utf8");

test("a failed load shows an error with retry, not the empty welcome", () => {
  assert.doesNotMatch(src, /r\.ok \? r\.json\(\) : \[\]/);
  assert.match(src, /if \(!r\.ok\) throw new Error/);
  assert.match(src, /\{loadError \? \(\s*<LoadFailureNotice/);
});

test("each row's title is a real link", () => {
  assert.match(src, /<Link\s+href=\{`\/app\/estimates\/\$\{est\.id\}`\}/);
});

test("duplicating names the copy and offers to open it", () => {
  assert.match(src, /toast\.success\(`Copy created as \$\{copy\.estimateNumber/);
  assert.match(src, /label: "Open"/);
});

test("the date column says what it is and the list can be searched", () => {
  assert.match(src, />Last edited</);
  assert.doesNotMatch(src, /font-normal text-right">Date</);
  assert.match(src, /aria-label="Search estimates"/);
  assert.match(src, /e\.estimateNumber\.toLowerCase\(\)\.includes\(q\)/);
});
