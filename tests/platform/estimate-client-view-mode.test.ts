/**
 * Live 2026-09-23: choosing Summary for the client also replaced the
 * producer's line editor with a read-only preview, the switch stayed live on
 * an accepted (locked) estimate whose save then refused, the two radios were
 * not one group, and the printed Summary added item counts the portal never
 * shows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const print = readFileSync("lib/estimate-print.tsx", "utf8");

test("the line editor does not depend on the client view mode", () => {
  assert.doesNotMatch(src, /\{viewMode === "DETAILED" \? \(/);
  assert.doesNotMatch(src, /Switch to Detailed to add or change line items/);
  assert.match(src, /viewMode === "SUMMARY" && lineItems\.length > 0 && \(\s*<details/);
  assert.match(src, /Preview what the client sees \(Summary\)/);
});

test("the switch is one radio group and locks with the estimate", () => {
  assert.match(src, /role="radiogroup"/);
  assert.equal((src.match(/name="estimate-client-view-mode"/g) ?? []).length, 2);
  const group = src.slice(src.indexOf('role="radiogroup"'), src.indexOf("handleCopyPortalLink}"));
  assert.equal((group.match(/disabled=\{locked\}/g) ?? []).length, 2);
});

test("the printed Summary shows section totals only, like the portal", () => {
  assert.doesNotMatch(print, /"item" : "items"/);
});
