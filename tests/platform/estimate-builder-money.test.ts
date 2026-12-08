import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { dollarsToCents, formatCents } from "../../lib/money";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("estimate builder total renders two-decimal money", () => {
  assert.equal(formatCents(dollarsToCents(1500.5)), "$1,500.50");
  assert.equal(formatCents(dollarsToCents(0)), "$0.00");
});

test("EstimateBuilder routes the total display through lib/money", () => {
  const source = read("app/app/estimates/EstimateBuilder.tsx");
  assert.match(source, /from "@\/lib\/money"/);
  assert.match(source, /formatCents\(dollarsToCents\(total\)\)/);
  assert.doesNotMatch(source, /toLocaleString/);
});
