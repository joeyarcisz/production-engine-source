/**
 * Live 2026-09-24: the line editor showed totals for negative or fractional
 * quantities and days that Save then refused, removed a line in one click with
 * no way back, added custom lines that did not open for editing, had no way to
 * see or edit a line's notes, and showed an unlabeled owner-labor star.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const row = readFileSync("components/admin/LineItemRow.tsx", "utf8");
const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");

function load() {
  const body = row.slice(row.indexOf("function clampQuantity"), row.indexOf("function isPercentRate"));
  const js = body.replace(/\(value: number\)/g, "(value)").replace(/\/\*\*[\s\S]*?\*\//g, "");
  return new Function(`${js}; return { clampQuantity, clampDays };`)() as {
    clampQuantity: (n: number) => number;
    clampDays: (n: number) => number;
  };
}

test("quantity and days hold to the save route's limits", () => {
  const { clampQuantity, clampDays } = load();
  assert.equal(clampQuantity(-3), 0);
  assert.equal(clampQuantity(20_000), 9_999);
  assert.equal(clampQuantity(2.5), 2.5);
  assert.equal(clampDays(-1), 0);
  assert.equal(clampDays(1.6), 2);
  assert.equal(clampDays(400), 365);
  assert.equal(clampDays(Number.NaN), 0);
  assert.match(row, /clampQuantity\(Number\(e\.target\.value\)\)/);
  assert.match(row, /clampDays\(Number\(e\.target\.value\)\)/);
});

test("removing a line offers Undo that restores it in place", () => {
  const fn = src.slice(src.indexOf("function removeLineItem("), src.indexOf("function moveLineItem("));
  assert.match(fn, /label: "Undo"/);
  assert.match(fn, /\.\.\.prev\.slice\(0, index\),\s*removed,\s*\.\.\.prev\.slice\(index\)/);
});

test("a new custom line opens for naming and never saves blank", () => {
  assert.doesNotMatch(src, /name: "Custom Item"/);
  assert.match(row, /autoFocus=\{!item\.name\}/);
  assert.match(src, /name: li\.name\.trim\(\) \|\| "Custom item"/);
});

test("notes are editable and the owner-labor star is labeled", () => {
  assert.match(row, /handleChange\("notes", e\.target\.value\)/);
  assert.match(row, /aria-label="Your own labor"/);
});
