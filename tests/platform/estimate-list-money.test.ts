import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { dollarsToCents, formatCents, sumCents } from "../../lib/money";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("estimate list totals render two-decimal money", () => {
  assert.equal(formatCents(dollarsToCents(37342.5)), "$37,342.50");
  assert.equal(formatCents(dollarsToCents(0)), "$0.00");
});

test("pipeline total sums donor dollars as integer cents", () => {
  assert.equal(
    formatCents(sumCents([37342.5, 0, 1200.75].map(dollarsToCents))),
    "$38,543.25"
  );
});

test("EstimateList routes money display through lib/money", () => {
  const source = read("app/app/estimates/EstimateList.tsx");
  assert.match(source, /from "@\/lib\/money"/);
  assert.match(source, /formatCents\(/);
  assert.match(source, /dollarsToCents\(/);
  assert.doesNotMatch(source, /toLocaleString/);
});
