/**
 * Plan and credit-pack Checkout take cards only. Left to the Stripe account's
 * payment-method settings, Checkout can offer a US bank debit, which can fail
 * or be returned days after checkout. Stripe charges a fee for the failure and
 * for a bank dispute, so the owner pays with nothing collected. Pricing must
 * never cost the owner money, so each Checkout names its methods itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** The argument object of every `checkout.sessions.create(` call in a file. */
function checkoutCalls(path: string): string[] {
  const source = readFileSync(path, "utf8");
  const calls: string[] = [];
  let from = 0;
  for (;;) {
    const start = source.indexOf("checkout.sessions.create(", from);
    if (start === -1) return calls;
    const end = source.indexOf("\n    },\n", start);
    assert.ok(end > start, `${path}: could not find the end of the Checkout parameters`);
    calls.push(source.slice(start, end));
    from = end;
  }
}

for (const path of ["lib/billing/checkout.ts", "lib/billing/credit-packs.ts"]) {
  test(`${path} opens Checkout for cards only`, () => {
    const calls = checkoutCalls(path);
    assert.ok(calls.length > 0, `${path}: no Checkout call found`);
    for (const call of calls) {
      assert.match(call, /payment_method_types: \["card"\]/);
      assert.doesNotMatch(call, /us_bank_account|payment_method_configuration/);
    }
  });
}
