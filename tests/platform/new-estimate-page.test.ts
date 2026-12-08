/**
 * Live 2026-09-24: on the new estimate page, saving the AI option and then
 * clicking another option seeded a fresh unsaved builder, and saving again
 * made a second estimate. Switching also dropped edits silently, the address
 * stayed /new after saving, the option's exclusions, terms and assumptions
 * never reached the estimate, and option totals were whole dollars.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync("app/app/estimates/new/page.tsx", "utf8");
const builder = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");

test("creating the estimate names it in the address and locks the options", () => {
  assert.match(builder, /onCreated\?\.\(data\.id, data\.estimateNumber \?\? null\)/);
  assert.match(page, /window\.history\.replaceState\(null, "", `\/app\/estimates\/\$\{id\}`\)/);
  assert.match(page, /if \(saved \|\| key === selectedPath\) return;/);
  assert.match(page, /disabled=\{saved !== null && !selected\}/);
});

test("switching options asks before replacing edited lines", () => {
  assert.match(builder, /onSeededLinesEditedChange\(JSON\.stringify\(lineItems\) !== seededLinesKeyRef\.current\)/);
  assert.match(page, /seededLinesEdited &&\s*!\(await confirm\(/);
  assert.doesNotMatch(page, /onClick=\{\(\) => setSelectedPath\(key\)\}/);
});

test("the option's exclusions, terms and assumptions seed the client notes", () => {
  assert.match(page, /clientNotes: seededClientNotes\(aiData, activePath\)/);
  assert.match(page, /\["Not included", path\.notIncluded\]/);
  assert.match(builder, /if \(initialData\.clientNotes\) setClientNotes\(initialData\.clientNotes\)/);
});

test("option totals are to the cent", () => {
  assert.match(page, /const fmt = \(n: number\) => formatCents\(dollarsToCents\(n\)\)/);
});
