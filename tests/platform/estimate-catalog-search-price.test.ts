/**
 * Live 2026-09-23: the catalog search showed "$1,092.5/day" and printed the
 * producer's own markup ("base $950 + 15%") under every marked-up price.
 * Prices now render through the shared cents formatter and the markup line is gone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("components/admin/EstimateSearch.tsx", "utf8");

test("catalog prices use the two-decimal cents formatter", () => {
  assert.match(source, /formatCents\(dollarsToCents\(rate\)\)/);
  assert.doesNotMatch(source, /rate\.toLocaleString\(\)/);
});

test("catalog results do not show the markup breakdown", () => {
  assert.doesNotMatch(source, /base \{/);
  assert.doesNotMatch(source, /baseRate\.toLocaleString/);
});
