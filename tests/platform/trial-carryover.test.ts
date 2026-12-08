import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CHECKOUT_MIN_TRIAL_MS,
  checkoutTrialEnd,
  stripeTimestamp,
} from "../../lib/billing/trial-carryover";

/**
 * A trial owner who chooses a plan keeps the days the trial has left.
 *
 * WHAT WAS WRONG. createSubscriptionCheckout set no trial on the subscription,
 * so Stripe billed the moment Checkout completed. Someone ten days into a
 * 90-day trial who picked a plan paid eighty days early, and a Founding 100
 * workspace gave up "free until a client pays you" by choosing a plan at all.
 *
 * WHAT IS PINNED HERE. checkoutTrialEnd hands Checkout the trial's end while
 * the workspace is still TRIALING with at least Stripe's 48 hours (plus an
 * hour) to run, and nothing otherwise, and checkout.ts passes it to Stripe as
 * the subscription's trial_end.
 */

const NOW = new Date("2026-09-25T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(NOW.getTime() + ms);

test("a running trial carries its end date into Checkout", () => {
  const trialEndsAt = at(80 * DAY);
  assert.equal(checkoutTrialEnd({ status: "TRIALING", trialEndsAt }, NOW), trialEndsAt);
});

test("the floor is Stripe's 48 hours plus an hour of margin", () => {
  assert.equal(CHECKOUT_MIN_TRIAL_MS, 49 * HOUR);
  const justEnough = at(49 * HOUR);
  assert.equal(checkoutTrialEnd({ status: "TRIALING", trialEndsAt: justEnough }, NOW), justEnough);
  assert.equal(checkoutTrialEnd({ status: "TRIALING", trialEndsAt: at(49 * HOUR - 1) }, NOW), null);
  assert.equal(checkoutTrialEnd({ status: "TRIALING", trialEndsAt: at(20 * HOUR) }, NOW), null);
  assert.equal(
    checkoutTrialEnd({ status: "TRIALING", trialEndsAt: at(-DAY) }, NOW),
    null,
    "a trial that has already ended bills at checkout",
  );
});

test("only a workspace that is still trialing carries days over", () => {
  // A suspended or canceled workspace has no trial left to keep, so canceling
  // and choosing a plan again cannot restart one.
  const trialEndsAt = at(60 * DAY);
  for (const status of ["ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELED"] as const) {
    assert.equal(checkoutTrialEnd({ status, trialEndsAt }, NOW), null, status);
  }
  assert.equal(checkoutTrialEnd({ status: "TRIALING", trialEndsAt: null }, NOW), null);
});

test("Stripe gets whole seconds", () => {
  assert.equal(stripeTimestamp(new Date(1_790_000_000_999)), 1_790_000_000);
});

test("checkout hands Stripe the carried trial end", () => {
  const source = readFileSync("lib/billing/checkout.ts", "utf8");
  assert.match(source, /const trialEnd = checkoutTrialEnd\(tenant, new Date\(\)\);/);
  assert.match(source, /trial_end: stripeTimestamp\(trialEnd\)/);
});
