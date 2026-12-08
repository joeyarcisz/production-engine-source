import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("project Locations restores the donor operational header and workspace", () => {
  const page = read("app/app/production/projects/[id]/locations/page.tsx");
  for (const marker of [
    "Location Operations",
    "permit-linked",
    "tied to shoot days",
    "LocationsTab",
    "Primary Location",
  ]) assert.ok(page.includes(marker), `missing ${marker}`);
  assert.match(page, /runPageInTenantScope/);
  assert.doesNotMatch(page, /text-zinc-/);
});

test("Cash restores the donor live balance and manual-record interaction", () => {
  const page = read("app/app/financials/cashflow/page.tsx");
  const snapshot = read("components/admin/finance/CashPositionSnapshot.tsx");
  const route = read("app/api/admin/cash-position/route.ts");
  assert.match(page, /getLatestQboSnapshots/);
  assert.match(page, /CashPositionSnapshot/);
  assert.match(snapshot, /Enter it myself/);
  assert.match(snapshot, /api\/admin\/cash-position/);
  assert.match(route, /balanceCents/);
  assert.match(route, /withTenantRoute/);
});

test("QuickBooks reconcile restores the donor open and resolved alert queues", () => {
  const page = read("app/app/financials/qb-reconcile/page.tsx");
  const button = read(
    "app/app/financials/qb-reconcile/ResolveAlertButton.tsx",
  );
  for (const marker of [
    "QuickBooks mismatches",
    "Recently resolved",
    "DRIFT_LABELS",
    "Open document",
  ]) assert.ok(page.includes(marker), `missing ${marker}`);
  assert.match(button, /Mark resolved/);
  assert.match(button, /api\/admin\/quickbooks\/reconcile-alerts/);
  assert.doesNotMatch(page, /rounded-lg border border-white\/10/);
});
