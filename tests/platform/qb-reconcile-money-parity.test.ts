import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const source = readFileSync(
  path.join(ROOT, "app/app/financials/qb-reconcile/page.tsx"),
  "utf8",
);

test("QuickBooks total drift renders tenant invoice cents as dollars", () => {
  assert.match(source, /const MONEY_DRIFT_KINDS = new Set\(\["total"\]\)/);
  assert.match(source, /formatCents\(cents\)/);
  assert.match(
    source,
    /formatDriftValue\(\s*alert\.driftKind,\s*alert\.localValue,?\s*\)/,
  );
  assert.match(
    source,
    /formatDriftValue\(\s*alert\.driftKind,\s*alert\.qbValue,?\s*\)/,
  );
});

test("QuickBooks drift states the external-minus-local money difference", () => {
  assert.match(source, /function driftDifference\(/);
  assert.match(source, /const delta = qb - local/);
  assert.match(source, /QuickBooks is/);
  assert.match(source, /driftDifference\(/);
});

// The donor formats alert times in its own business timezone. Production
// Engine is multi-tenant, so a timezone literal is a de-glm violation; main's
// ISO rendering stays.
test("QuickBooks alert times carry no hardcoded timezone", () => {
  assert.doesNotMatch(source, /America\/Chicago/);
  assert.match(source, /alert\.detectedAt\s*\.toISOString\(\)/);
  assert.match(source, /alert\.resolvedAt\.toISOString\(\)\.slice\(0, 10\)/);
});
