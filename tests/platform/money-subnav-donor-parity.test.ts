import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The donor's owner-language Money tabs, pinned where they actually live.
 *
 * This used to read the labels out of CockpitSubnav.tsx and additionally
 * require that `MONEY_SUBNAV` and `aria-current` were ABSENT from that file.
 * Both halves were wrong. The list belongs in lib/app-subnav.ts because the
 * guidance gate (tests/platform/page-guidance.test.ts) walks that registry: a
 * seventh Money tab cannot ship without a written page of its own, and a list
 * inlined in the component sits outside the gate's reach. And `aria-current`
 * is how a screen reader says which tab you are standing on, so a guard
 * forbidding it was a guard against accessibility.
 */
const registry = readFileSync("lib/app-subnav.ts", "utf8");
const component = readFileSync(
  "components/admin/finance/CockpitSubnav.tsx",
  "utf8",
);

test("Money uses GLM's exact owner-language subnavigation", () => {
  for (const [label, href] of [
    ["Summary", "/app/financials"],
    ["Invoices", "/app/financials/invoices"],
    ["Cash", "/app/financials/cashflow"],
    ["Getting paid", "/app/financials/revenue"],
    ["Bills", "/app/financials/procurement"],
    ["Crew pay", "/app/financials/payroll"],
  ]) {
    assert.match(registry, new RegExp(`label: "${label}", href: "${href}"`));
  }
  assert.match(registry, /ariaLabel: "Money sections"/);
});

test("the component renders the registry and says which tab you are on", () => {
  assert.match(component, /MONEY_SUBNAV\.destinations/);
  assert.match(component, /aria-current="page"/);
});
