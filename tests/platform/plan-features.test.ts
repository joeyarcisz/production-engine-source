/**
 * Which plan carries which paid feature (lib/billing/plan-features.ts): the
 * one plan sold (SOLO) carries QuickBooks, the Claude connector and the API,
 * and the bank feed once it has paid. The retired tiers rank above it and
 * keep every feature for the workspaces still on them. Comped workspaces get
 * everything; workspaces the owner set up by hand get everything but the
 * bank feed; a lapsed plan gets nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlanTierKey, TenantStatus } from "@prisma/client";
import { planAllows, planFeatureMessage, planPausedMessage, type PlanFeature, type PlanSubject } from "@/lib/billing/plan-features";

const NO_COMPS: ReadonlySet<string> = new Set();
const FEATURES: readonly PlanFeature[] = ["quickbooks", "bankFeed", "connector"];

function subject(status: TenantStatus, planTier: PlanTierKey, subscribed: boolean, slug = "acme"): PlanSubject {
  return { slug, status, planTier, stripeSubscriptionId: subscribed ? "sub_test" : null };
}

function allowed(s: PlanSubject, comps: ReadonlySet<string> = NO_COMPS): Record<PlanFeature, boolean> {
  return {
    quickbooks: planAllows("quickbooks", s, comps),
    bankFeed: planAllows("bankFeed", s, comps),
    connector: planAllows("connector", s, comps),
  };
}

test("a paying subscription gets what its tier includes", () => {
  const everything = { quickbooks: true, bankFeed: true, connector: true };
  // The one plan sold, and every retired tier a workspace may still be on.
  for (const tier of ["SOLO", "STUDIO", "PRODUCTION", "AGENCY"] as const) {
    assert.deepEqual(allowed(subject("ACTIVE", tier, true)), everything, tier);
  }
  // Dunning keeps what the plan paid for.
  assert.deepEqual(allowed(subject("PAST_DUE", "SOLO", true)), everything);
});

test("the bank feed waits for a plan's first payment", () => {
  // A trial on a chosen plan, card on file, nothing charged yet.
  const unpaid = { quickbooks: true, bankFeed: false, connector: true };
  assert.deepEqual(allowed(subject("TRIALING", "SOLO", true)), unpaid);
  // A trial with no plan chosen runs on its stored tier, retired ones included.
  assert.deepEqual(allowed(subject("TRIALING", "SOLO", false)), unpaid);
  assert.deepEqual(allowed(subject("TRIALING", "STUDIO", false)), unpaid);
});

test("Free carries none of them, whatever tier is left on the row", () => {
  assert.deepEqual(allowed(subject("FREE", "FREE", false)), { quickbooks: false, bankFeed: false, connector: false });
  assert.deepEqual(allowed(subject("FREE", "AGENCY", true)), { quickbooks: false, bankFeed: false, connector: false });
});

test("a workspace the owner set up by hand keeps everything but the bank feed", () => {
  for (const tier of ["SOLO", "STUDIO", "PRODUCTION", "AGENCY"] as const) {
    assert.deepEqual(allowed(subject("ACTIVE", tier, false)), { quickbooks: true, bankFeed: false, connector: true }, tier);
  }
});

test("a comped workspace gets every feature, a lapsed plan gets none", () => {
  const comps = new Set(["comped"]);
  assert.deepEqual(allowed(subject("TRIALING", "SOLO", false, "comped"), comps), { quickbooks: true, bankFeed: true, connector: true });
  assert.deepEqual(allowed(subject("ACTIVE", "STUDIO", false, "comped"), comps), { quickbooks: true, bankFeed: true, connector: true });
  for (const status of ["CANCELED", "SUSPENDED"] as const) {
    for (const s of [subject(status, "AGENCY", true), subject(status, "AGENCY", true, "comped")]) {
      for (const feature of FEATURES) assert.equal(planAllows(feature, s, comps), false, `${status} ${s.slug} ${feature}`);
    }
  }
});

test("each refusal names the plan the feature comes with", () => {
  for (const feature of FEATURES) {
    assert.match(planFeatureMessage(feature), /the Production Engine plan/, feature);
    // No retired tier is ever offered.
    assert.doesNotMatch(planFeatureMessage(feature), /Producer|Studio|Company|and above/, feature);
  }
  assert.match(planFeatureMessage("bankFeed"), /first payment/);
});

test("a paused connection says it is paused and that nothing is lost", () => {
  for (const feature of FEATURES) {
    assert.match(planPausedMessage(feature), /the Production Engine plan/, feature);
    assert.doesNotMatch(planPausedMessage(feature), /Producer|Studio|Company|and above/, feature);
  }
  assert.match(planPausedMessage("quickbooks"), /stays saved/);
  assert.match(planPausedMessage("bankFeed"), /first payment/);
  assert.match(planPausedMessage("bankFeed"), /stay readable/);
  assert.match(planPausedMessage("connector"), /work again/);
});
