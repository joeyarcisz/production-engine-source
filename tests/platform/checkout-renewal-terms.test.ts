/**
 * Plan Checkout says the plan renews by itself and how to cancel, next to the
 * pay button (lib/billing/renewal-terms.ts). The price is left to Stripe's own
 * summary, so these terms carry no dollar figure that could disagree with it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHECKOUT_CUSTOM_TEXT_MAX, renewalTerms } from "../../lib/billing/renewal-terms";

test("monthly and yearly terms say the plan renews on its own and how to cancel", () => {
  for (const [interval, period] of [
    ["monthly", "month"],
    ["yearly", "year"],
  ] as const) {
    const terms = renewalTerms(interval, false);
    assert.match(terms, new RegExp(`renews automatically every ${period} until you cancel`));
    assert.match(terms, /Cancel anytime from Plan & Billing/);
    assert.match(terms, new RegExp(`end of the ${period} already paid for`));
    assert.doesNotMatch(terms, /Nothing is charged today/);
  }
});

test("a carried-over trial says nothing is charged today and when the first charge comes", () => {
  const terms = renewalTerms("monthly", true);
  assert.match(terms, /^Nothing is charged today\. The first charge is made when your free trial ends/);
  assert.match(terms, /renews automatically every month until you cancel/);
});

test("the terms carry no price and fit Stripe's limit", () => {
  for (const interval of ["monthly", "yearly"] as const) {
    for (const trial of [true, false]) {
      const terms = renewalTerms(interval, trial);
      assert.doesNotMatch(terms, /\$|\d/);
      assert.doesNotMatch(terms, /\u2014/);
      assert.ok(terms.length <= CHECKOUT_CUSTOM_TEXT_MAX);
    }
  }
});

test("plan Checkout shows the terms above the pay button", () => {
  const source = readFileSync("lib/billing/checkout.ts", "utf8");
  const start = source.indexOf("checkout.sessions.create(");
  assert.ok(start > -1, "no Checkout call in lib/billing/checkout.ts");
  const call = source.slice(start, source.indexOf("\n    },\n", start));
  assert.match(call, /mode: "subscription"/);
  assert.match(
    call,
    /custom_text: \{ submit: \{ message: renewalTerms\(input\.interval, trialEnd !== null\) \} \}/,
  );
});
