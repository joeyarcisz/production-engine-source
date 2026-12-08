import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PUBLIC_PLANS } from "../../lib/billing/catalog";
import {
  checkoutDestination,
  parsePlanIntent,
  planIntentLabel,
  withPlanIntent,
} from "../../lib/billing/plan-intent";

/**
 * A plan picked on /pricing by someone who is not signed in.
 *
 * WHAT WAS WRONG. The "Choose plan" buttons POST to /api/stripe/checkout, which
 * answers 401 without a session, and the button then sent the visitor to
 * /sign-in. Someone with no account landed on a sign-in form, and the plan and
 * interval they had just chosen were gone: /signup read no plan, so nothing
 * after it could have recovered the choice. That was the highest-intent click
 * on the site.
 *
 * WHAT IS PINNED HERE. The 401 now goes to /signup with the choice attached,
 * and every stop after it (the signup form, the emailed confirmation link, the
 * confirm button) reads it back through parsePlanIntent, which keeps only a
 * real plan and a real interval and drops anything else.
 */

test("every public plan is accepted with either interval", () => {
  for (const plan of PUBLIC_PLANS) {
    for (const interval of ["monthly", "yearly"] as const) {
      assert.deepEqual(parsePlanIntent(plan.key, interval), { planTierKey: plan.key, interval });
    }
  }
});

test("anything that is not a real plan and interval reads as no choice", () => {
  const ignored: Array<[unknown, unknown]> = [
    ["ENTERPRISE", "monthly"],
    // Retired plans are not sold, so an old link to one reads as no choice.
    ["STUDIO", "monthly"],
    ["PRODUCTION", "yearly"],
    ["AGENCY", "monthly"],
    ["solo", "monthly"],
    ["Production Engine", "monthly"],
    ["SOLO", "weekly"],
    ["SOLO", "Monthly"],
    ["SOLO", undefined],
    [undefined, "monthly"],
    [undefined, undefined],
    ["", ""],
    [["SOLO"], "monthly"],
    ["SOLO", ["monthly", "yearly"]],
    [1, "monthly"],
    [null, null],
    [{ planTierKey: "SOLO" }, "monthly"],
  ];
  for (const [plan, interval] of ignored) {
    assert.equal(parsePlanIntent(plan, interval), null, JSON.stringify([plan, interval]));
  }
});

test("the choice rides a path as plan and interval, and reads back intact", () => {
  const intent = { planTierKey: "SOLO", interval: "yearly" } as const;

  assert.equal(withPlanIntent("/signup", null), "/signup");
  assert.equal(withPlanIntent("/signup", intent), "/signup?plan=SOLO&interval=yearly");
  assert.equal(
    withPlanIntent("https://production-engine.com/signup/verify/tok", intent),
    "https://production-engine.com/signup/verify/tok?plan=SOLO&interval=yearly",
  );
  assert.equal(withPlanIntent("/signup?from=pricing", intent), "/signup?from=pricing&plan=SOLO&interval=yearly");

  const query = new URL(withPlanIntent("/signup", intent), "https://production-engine.com").searchParams;
  assert.deepEqual(parsePlanIntent(query.get("plan"), query.get("interval")), intent);
});

test("a signed-out plan click goes to signup with the plan and interval, not to sign-in", () => {
  const intent = { planTierKey: "SOLO", interval: "yearly" } as const;

  assert.equal(
    checkoutDestination(intent, { ok: false, status: 401 }),
    "/signup?plan=SOLO&interval=yearly",
  );
  assert.equal(
    checkoutDestination({ planTierKey: "SOLO", interval: "monthly" }, { ok: false, status: 401 }),
    "/signup?plan=SOLO&interval=monthly",
  );
});

test("a signed-in plan click still goes to the Checkout URL, and errors go nowhere", () => {
  const intent = { planTierKey: "SOLO", interval: "monthly" } as const;
  const url = "https://checkout.stripe.com/c/pay/cs_test_abc";

  assert.equal(checkoutDestination(intent, { ok: true, status: 200, url }), url);
  assert.equal(checkoutDestination(intent, { ok: true, status: 200 }), null);
  for (const status of [400, 403, 409, 500, 503]) {
    assert.equal(checkoutDestination(intent, { ok: false, status, url }), null, String(status));
  }
});

test("the button routes every answer through checkoutDestination", () => {
  const source = readFileSync("components/billing/PlanCheckoutButton.tsx", "utf8");
  assert.match(source, /checkoutDestination\(\{ planTierKey, interval \}, answer\)/);
  assert.doesNotMatch(source, /["']\/sign-in["']/);
});

test("the copy names the plan the way /pricing does", () => {
  assert.equal(planIntentLabel({ planTierKey: "SOLO", interval: "monthly" }), "the Production Engine plan, billed monthly");
  assert.equal(planIntentLabel({ planTierKey: "SOLO", interval: "yearly" }), "the Production Engine plan, billed yearly");
});
