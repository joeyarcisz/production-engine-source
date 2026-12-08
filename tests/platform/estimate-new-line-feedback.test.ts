/**
 * Live 2026-09-23: picking "1st AC" from the catalog on a two-day estimate
 * with no shoot days set added it at 1 day (half its neighbours' cost), gave
 * no sign where it landed, and nothing said the change was unsaved.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { defaultDaysForNewLine } from "../../lib/estimate-line-order";

const day = (days: number) => ({ rateType: "DAY", days });

test("shoot days win when the estimate has them", () => {
  assert.equal(defaultDaysForNewLine(3, [day(2), day(2)]), 3);
});

test("without shoot days, a new line takes the most common per-day count", () => {
  assert.equal(defaultDaysForNewLine("", [day(2), day(2), day(5), day(1)]), 2);
  assert.equal(
    defaultDaysForNewLine("", [day(2), { rateType: "FLAT", days: 9 }, { rateType: "FLAT", days: 9 }]),
    2,
    "flat lines do not vote",
  );
});

test("ties go to the longer count and an empty estimate falls back to 1", () => {
  assert.equal(defaultDaysForNewLine("", [day(1), day(2)]), 2);
  assert.equal(defaultDaysForNewLine("", []), 1);
  assert.equal(defaultDaysForNewLine(0, []), 1);
});

test("the builder flags the new line and unsaved changes", () => {
  const source = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
  assert.equal((source.match(/defaultDaysForNewLine\(shootDays, prev\)/g) ?? []).length, 2);
  assert.match(source, /data-line-index=\{item\.originalIndex\}/);
  assert.match(source, /Unsaved changes/);
  assert.match(source, /beforeunload/);
});

test("a successful save confirms itself beside the button", () => {
  const source = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
  // Live 2026-09-23: the flag was set by the load-time snapshot instead, so
  // "Saved" flashed on page load and never after a save. Pin it to handleSave.
  const save = source.slice(
    source.indexOf("async function handleSave()"),
    source.indexOf("async function handleOpenPortal()"),
  );
  assert.match(save, /setJustSaved\(true\)/);
  assert.equal((source.match(/setJustSaved\(true\)/g) ?? []).length, 1);
  assert.match(source, />\s*Saved\s*</);
});
