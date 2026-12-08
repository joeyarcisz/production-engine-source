import assert from "node:assert/strict";
import test from "node:test";
import {
  decideFoundingExtension,
  decideReferralReward,
  FOUNDING_EXTENSION_DAYS,
  FOUNDING_MAX_FREE_DAYS,
  FOUNDING_REFERRAL_DAYS,
  normalizeReferrerSlug,
  FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS,
} from "../../lib/billing/founding-terms";

const DAY = 24 * 60 * 60 * 1000;
const createdAt = new Date("2026-10-01T00:00:00Z");
const at = (days: number) => new Date(createdAt.getTime() + days * DAY);

test("a founding trial with no client paid moves out a month as its end nears", () => {
  const next = decideFoundingExtension({
    createdAt,
    trialEndsAt: at(90),
    clientHasPaid: false,
    now: at(87),
  });
  assert.deepEqual(next, at(90 + FOUNDING_EXTENSION_DAYS));
});

test("it does not move while the end is still more than four days out", () => {
  assert.equal(
    decideFoundingExtension({ createdAt, trialEndsAt: at(90), clientHasPaid: false, now: at(80) }),
    null,
  );
});

test("once a client has paid, the trial runs out normally", () => {
  assert.equal(
    decideFoundingExtension({ createdAt, trialEndsAt: at(90), clientHasPaid: true, now: at(89) }),
    null,
  );
});

test("the free run never passes a year from signup", () => {
  assert.deepEqual(
    decideFoundingExtension({ createdAt, trialEndsAt: at(350), clientHasPaid: false, now: at(348) }),
    at(FOUNDING_MAX_FREE_DAYS),
  );
  assert.equal(
    decideFoundingExtension({
      createdAt,
      trialEndsAt: at(FOUNDING_MAX_FREE_DAYS),
      clientHasPaid: false,
      now: at(FOUNDING_MAX_FREE_DAYS - 1),
    }),
    null,
  );
});

test("a founder on a trialing subscription moves out before Stripe's 7-day reminder", () => {
  // Stripe can email "your trial ends in 7 days" on its own, so the window
  // for a subscription trial is eight days, not the sweep's four.
  assert.equal(FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS, 8);
  const subscriptionTrial = {
    createdAt,
    trialEndsAt: at(90),
    clientHasPaid: false,
    extendWithinDays: FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS,
  };
  assert.equal(decideFoundingExtension({ ...subscriptionTrial, now: at(81) }), null, "nine days out stays put");
  assert.deepEqual(
    decideFoundingExtension({ ...subscriptionTrial, now: at(82) }),
    at(90 + FOUNDING_EXTENSION_DAYS),
  );
  assert.equal(
    decideFoundingExtension({ ...subscriptionTrial, clientHasPaid: true, now: at(85) }),
    null,
    "a paid client still ends it",
  );
});

test("an end already missed extends from now, not from the stale date", () => {
  assert.deepEqual(
    decideFoundingExtension({ createdAt, trialEndsAt: at(90), clientHasPaid: false, now: at(92) }),
    at(92 + FOUNDING_EXTENSION_DAYS),
  );
});

test("a referral adds a month to the referrer's free run", () => {
  const next = decideReferralReward({ createdAt, trialEndsAt: at(90), now: at(20) });
  assert.deepEqual(next, at(90 + FOUNDING_REFERRAL_DAYS));
});

test("referrals never push the free run past a year", () => {
  assert.deepEqual(
    decideReferralReward({ createdAt, trialEndsAt: at(350), now: at(200) }),
    at(FOUNDING_MAX_FREE_DAYS),
  );
  assert.equal(
    decideReferralReward({ createdAt, trialEndsAt: at(FOUNDING_MAX_FREE_DAYS), now: at(300) }),
    null,
  );
});

test("a referral code is a workspace slug, anything else is dropped", () => {
  assert.equal(normalizeReferrerSlug(" Night-Crew "), "night-crew");
  assert.equal(normalizeReferrerSlug("../admin"), null);
  assert.equal(normalizeReferrerSlug(["a"]), null);
  assert.equal(normalizeReferrerSlug(""), null);
});
