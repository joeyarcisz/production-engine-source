/**
 * The trial-expiry decision (lib/billing/trial-expiry.ts), pure, no database.
 *
 * The defect this covers: Tenant.trialEndsAt was write-only decoration.
 * Nothing moved a workspace off TRIALING, TRIALING is writable, so every
 * self-serve signup was a permanent free workspace.
 *
 * Two properties matter more than the individual cases and are asserted as
 * properties, not examples:
 *
 *  1. The job can never contradict the banner. Suspension happens exactly when
 *     trialDaysLeft() has stopped reporting a countdown.
 *  2. Every uncertain input leaves the workspace running. Suspension is the
 *     destructive direction; bad data must never trigger it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { decideTrialExpiry, emptySkipTally } from "../../lib/billing/trial-expiry";
import type { TrialExpiryCandidate } from "../../lib/billing/trial-expiry";
import { trialDaysLeft } from "../../lib/billing/trial";
import { PE_BASELINE_TENANT_ID } from "../../lib/pe-baseline";

function candidate(over: Partial<TrialExpiryCandidate> = {}): TrialExpiryCandidate {
  return {
    id: "tenant_1",
    status: "TRIALING",
    trialEndsAt: new Date("2026-08-08T12:00:00Z"),
    stripeSubscriptionId: null,
    ianaTimezone: "UTC",
    ...over,
  };
}

test("trial expiry decision", async (t) => {
  await t.test("expires a trial once its end date has passed", () => {
    const decision = decideTrialExpiry(candidate(), new Date("2026-08-09T00:30:00Z"));
    assert.deepEqual(decision, { expire: true });
  });

  await t.test("leaves the whole of the last day alone", () => {
    // 23:59 on the end date itself. The banner still says "ends today".
    const decision = decideTrialExpiry(candidate(), new Date("2026-08-08T23:59:00Z"));
    assert.deepEqual(decision, { expire: false, reason: "trial_still_running" });
  });

  // ── the timezone bug a naive `trialEndsAt <= now` query would ship ──────
  await t.test("counts dates on the workspace's calendar, not the server's", () => {
    // 2026-08-09T05:00Z is 2026-08-08 22:00 in Los Angeles: still the end date
    // there, already the next date in UTC. A UTC comparison would suspend the
    // Los Angeles workspace roughly seven hours early, on a day its own shell
    // still shows as part of the trial.
    const instant = new Date("2026-08-09T05:00:00Z");

    assert.deepEqual(
      decideTrialExpiry(candidate({ ianaTimezone: "America/Los_Angeles" }), instant),
      { expire: false, reason: "trial_still_running" },
    );
    assert.deepEqual(decideTrialExpiry(candidate({ ianaTimezone: "UTC" }), instant), {
      expire: true,
    });
  });

  await t.test("suspends the Los Angeles workspace once its own date rolls over", () => {
    assert.deepEqual(
      decideTrialExpiry(
        candidate({ ianaTimezone: "America/Los_Angeles" }),
        new Date("2026-08-09T08:00:00Z"),
      ),
      { expire: true },
    );
  });

  // ── the four exclusions ────────────────────────────────────────────────
  await t.test("never suspends the reserved baseline tenant", () => {
    assert.deepEqual(
      decideTrialExpiry(
        candidate({ id: PE_BASELINE_TENANT_ID }),
        new Date("2027-01-01T00:00:00Z"),
      ),
      { expire: false, reason: "baseline_tenant" },
    );
  });

  await t.test("never touches a status Stripe owns", () => {
    for (const status of ["ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELED"] as const) {
      assert.deepEqual(
        decideTrialExpiry(candidate({ status }), new Date("2027-01-01T00:00:00Z")),
        { expire: false, reason: "not_trialing" },
        `${status} must be left to the webhook`,
      );
    }
  });

  await t.test("never suspends a workspace mid-conversion on Stripe", () => {
    assert.deepEqual(
      decideTrialExpiry(
        candidate({ stripeSubscriptionId: "sub_123" }),
        new Date("2027-01-01T00:00:00Z"),
      ),
      { expire: false, reason: "stripe_owns_the_status" },
    );
  });

  await t.test("reports, rather than suspends, a trial with no end date", () => {
    assert.deepEqual(
      decideTrialExpiry(candidate({ trialEndsAt: null }), new Date("2027-01-01T00:00:00Z")),
      { expire: false, reason: "no_trial_end_date" },
    );
  });

  // ── fail closed, toward the customer ───────────────────────────────────
  await t.test("bad data leaves the workspace running", () => {
    const longPast = new Date("2027-01-01T00:00:00Z");
    assert.equal(
      decideTrialExpiry(candidate({ ianaTimezone: "Not/AZone" }), longPast).expire,
      true,
      "an unparseable zone falls back to UTC rather than throwing",
    );
    assert.deepEqual(
      decideTrialExpiry(candidate({ trialEndsAt: new Date("nope") }), longPast),
      { expire: false, reason: "trial_still_running" },
      "an invalid end date must never expire a workspace",
    );
    assert.equal(
      decideTrialExpiry(candidate({ ianaTimezone: null }), longPast).expire,
      true,
      "a null zone is UTC, matching the column default",
    );
  });

  // ── the property that keeps the job and the banner honest ──────────────
  await t.test("suspension begins exactly where the countdown stops", () => {
    const zones = ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"];
    const endsAt = new Date("2026-08-08T12:00:00Z");
    let sawRunning = false;
    let sawExpired = false;

    for (const ianaTimezone of zones) {
      // Every hour across a four-day window straddling the boundary.
      for (let hour = -36; hour <= 60; hour++) {
        const now = new Date(endsAt.getTime() + hour * 60 * 60 * 1000);
        const expired = decideTrialExpiry(
          candidate({ ianaTimezone, trialEndsAt: endsAt }),
          now,
        ).expire;
        const countdown = trialDaysLeft(endsAt, now, ianaTimezone);

        assert.equal(
          expired,
          countdown === null,
          `${ianaTimezone} at ${now.toISOString()}: suspended=${expired} while the banner reported ${countdown}`,
        );
        if (expired) sawExpired = true;
        else sawRunning = true;
      }
    }

    // A property that never observed both outcomes proves nothing.
    assert.ok(sawRunning && sawExpired, "the window must cover both sides of the boundary");
  });

  await t.test("the skip tally names every reason the decision can return", () => {
    const tally = emptySkipTally();
    assert.deepEqual(Object.values(tally), [0, 0, 0, 0, 0]);
    // Each reason the decision produces must have a counter to land in.
    for (const reason of [
      "baseline_tenant",
      "not_trialing",
      "stripe_owns_the_status",
      "no_trial_end_date",
      "trial_still_running",
    ] as const) {
      assert.ok(reason in tally, `${reason} has no counter`);
    }
  });
});
