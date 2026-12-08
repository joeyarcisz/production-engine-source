/**
 * The /pricing plan cards (lib/billing/plan-card.ts) state what the product
 * enforces: limits from PLAN_CATALOG, AI credits from lib/ai/credits.ts, and
 * features from planAllows for a paying subscription on that plan. A card
 * that promised a feature the gate refuses would be a false claim on the
 * pricing page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowsExtraSeats, PLAN_CATALOG, PUBLIC_PLANS } from "@/lib/billing/catalog";
import { planCardRows } from "@/lib/billing/plan-card";
import { planAllows, type PlanSubject } from "@/lib/billing/plan-features";
import { formatSeatLimit } from "@/lib/billing/founding-terms";
import { INCLUDED_CREDITS } from "@/lib/ai/credits";

const NO_COMPS: ReadonlySet<string> = new Set();

function row(rows: ReturnType<typeof planCardRows>, label: string): string {
  const found = rows.find((candidate) => candidate.label === label);
  assert.ok(found, `no "${label}" row`);
  return found.value;
}

test("every published card states the same rows in the same order", () => {
  const labels = PUBLIC_PLANS.map((plan) => planCardRows(plan).map((r) => r.label));
  for (const set of labels) assert.deepEqual(set, labels[0]);
});

test("each card's limits and credits match the catalog", () => {
  for (const plan of PUBLIC_PLANS) {
    const rows = planCardRows(plan);
    assert.equal(row(rows, "Team seats"), formatSeatLimit(plan.includedSeats), plan.name);
    assert.equal(
      row(rows, "Live jobs"),
      plan.activeProjectLimit == null ? "Unlimited" : String(plan.activeProjectLimit),
      plan.name,
    );
    assert.equal(row(rows, "AI credits a month"), String(INCLUDED_CREDITS[plan.key]), plan.name);
  }
});

test("the one plan's card reads unlimited seats and live jobs, 25 GB and 15 credits", () => {
  assert.deepEqual(
    planCardRows(PLAN_CATALOG.SOLO).map((r) => [r.label, r.value]),
    [
      ["Team seats", "Unlimited"],
      ["Live jobs", "Unlimited"],
      ["File storage", "25 GB"],
      ["AI credits a month", "15"],
      ["QuickBooks and bank feed", "Yes"],
      ["Claude connector and API", "Yes"],
      ["Clients and crew", "Unlimited"],
    ],
  );
  // Seats are already unlimited, so there is nothing to add.
  assert.equal(allowsExtraSeats("SOLO"), false);
  assert.equal(PUBLIC_PLANS.length, 1);
  assert.equal(PUBLIC_PLANS[0], PLAN_CATALOG.SOLO);
});

test("each card's feature rows match the gates for a paying subscription", () => {
  for (const plan of PUBLIC_PLANS) {
    const paying: PlanSubject = {
      slug: `paying-${plan.key}`,
      status: "ACTIVE",
      planTier: plan.key,
      stripeSubscriptionId: "sub_test",
    };
    const quickbooks = planAllows("quickbooks", paying, NO_COMPS);
    const bankFeed = planAllows("bankFeed", paying, NO_COMPS);
    // The card states the two on one row, so they must start on the same plan.
    assert.equal(quickbooks, bankFeed, `${plan.name}: QuickBooks and the bank feed differ`);
    const connector = planAllows("connector", paying, NO_COMPS);
    const rows = planCardRows(plan);
    assert.equal(row(rows, "QuickBooks and bank feed"), quickbooks ? "Yes" : "No", plan.name);
    assert.equal(row(rows, "Claude connector and API"), connector ? "Yes" : "No", plan.name);
  }
});
