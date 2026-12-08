/**
 * Live 2026-09-24: the estimate catalog offered 5 of 26 sections as buttons,
 * priced a 15% fee as "$15.00", stopped at 50 results without saying so, had
 * no keyboard selection, and closed after every pick.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("components/admin/EstimateSearch.tsx", "utf8");

test("section buttons come from the catalog, in estimate order", () => {
  assert.doesNotMatch(src, /CATEGORY_FILTERS/);
  assert.match(src, /CATEGORY_ORDER\.filter\(\(cat\) =>\s*catalog\.some\(\(item\) => item\.category === cat\)/);
  assert.match(src, /\["All", \.\.\.sections\]\.map/);
});

test("percent items read as a percent", () => {
  assert.match(src, /if \(rateType\.startsWith\("PERCENT_OF_"\)\) return `\$\{rate\}%`;/);
});

test("the 50-row cap is stated", () => {
  assert.match(src, /Showing \{RESULT_LIMIT\} of \{filtered\.length\}\. Type to narrow\./);
});

test("arrow keys and Enter pick, and the list stays open after a pick", () => {
  assert.match(src, /e\.key === "ArrowDown"/);
  assert.match(src, /e\.key === "Enter"/);
  const select = src.slice(src.indexOf("function handleSelect("), src.indexOf("function handleKeyDown("));
  assert.doesNotMatch(select, /setShowDropdown\(false\)|setQuery\(""\)/);
});
