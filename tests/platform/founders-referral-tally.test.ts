/**
 * The platform Founders table counts each founder's referrals and, while the
 * nightly referral pass is off, how many of those months are still waiting
 * on it. A waiting month is a SignupRequest with rewardSettledAt null.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { tallyReferrals } from "../../lib/billing/founding-referrals";

test("tallyReferrals counts referrals and waiting months per founder", () => {
  const settled = new Date("2026-09-27T09:00:00Z");
  const tally = tallyReferrals([
    { referrerSlug: "north-light", rewardSettledAt: settled },
    { referrerSlug: "north-light", rewardSettledAt: null },
    { referrerSlug: "north-light", rewardSettledAt: settled },
    { referrerSlug: "cinder", rewardSettledAt: settled },
    { referrerSlug: null, rewardSettledAt: null },
  ]);
  assert.deepEqual(Object.fromEntries(tally), {
    "north-light": { total: 3, waiting: 1 },
    cinder: { total: 1, waiting: 0 },
  });
  assert.equal(tallyReferrals([]).size, 0);
});

test("the Founders page reads the settle column and names the switch", () => {
  const page = readFileSync("app/(platform-admin)/platform/founders/page.tsx", "utf8");
  assert.match(page, /rewardSettledAt: true/);
  assert.match(page, /tallyReferrals\(referred\)/);
  assert.match(page, /waiting\)`/);
  assert.match(page, /FOUNDING_REFERRAL_PASS_ENABLED=1 is set in production/);
});
