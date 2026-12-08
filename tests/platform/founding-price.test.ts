/**
 * Founders pay $199 for Studio through a price of its own once it exists
 * (lib/billing/founding-price.ts), and the First Ignition discount only until
 * then.
 *
 * WHAT WAS WRONG. The discount took 50% off the $399 list price, which is
 * $199.50, not the $199 every page promised. It also halved extra seats and
 * followed a founder who moved to Company in the billing portal.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  configuredFoundingPriceId,
  foundingCheckoutTerms,
  isConfiguredFoundingPriceId,
} from "../../lib/billing/founding-price";
import { BillingConfigurationError } from "../../lib/billing/stripe";
import { planTierForPrice } from "../../lib/billing/subscription-sync";

const NAMES = [
  "STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY",
  "STRIPE_PRICE_STUDIO_FOUNDING_YEARLY",
  "STRIPE_FIRST_IGNITION_ID",
] as const;

function withEnv(values: Partial<Record<(typeof NAMES)[number], string>>, run: () => void | Promise<void>) {
  const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  for (const name of NAMES) {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
  const restore = () => {
    for (const name of NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  };
  try {
    const result = run();
    if (result instanceof Promise) return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test("the founding price replaces the discount once it exists", () =>
  withEnv(
    {
      STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY: "price_founding_m",
      STRIPE_PRICE_STUDIO_FOUNDING_YEARLY: "price_founding_y",
      STRIPE_FIRST_IGNITION_ID: "FIRST_IGNITION",
    },
    () => {
      assert.deepEqual(foundingCheckoutTerms("monthly"), { priceId: "price_founding_m" });
      assert.deepEqual(foundingCheckoutTerms("yearly"), { priceId: "price_founding_y" });
    },
  ));

test("until then founders keep the First Ignition discount", () =>
  withEnv({ STRIPE_FIRST_IGNITION_ID: "FIRST_IGNITION" }, () => {
    assert.equal(configuredFoundingPriceId("monthly"), null);
    assert.deepEqual(foundingCheckoutTerms("monthly"), { coupon: "FIRST_IGNITION" });
  }));

test("with neither, a founder's checkout is refused rather than sold at list price", () =>
  withEnv({}, () => {
    assert.throws(() => foundingCheckoutTerms("monthly"), BillingConfigurationError);
  }));

test("a founding subscription syncs as Studio", () =>
  withEnv(
    {
      STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY: "price_founding_m",
      STRIPE_PRICE_STUDIO_FOUNDING_YEARLY: "price_founding_y",
    },
    async () => {
      assert.equal(isConfiguredFoundingPriceId("price_founding_y"), true);
      assert.equal(isConfiguredFoundingPriceId("price_other"), false);
      assert.equal(await planTierForPrice("price_founding_m"), "PRODUCTION");
      assert.equal(await planTierForPrice("price_founding_y"), "PRODUCTION");
    },
  ));

test("checkout bills the founding price itself and names it in the metadata", () => {
  const source = readFileSync("lib/billing/checkout.ts", "utf8");
  assert.match(source, /\{ price: planPriceId, quantity: 1 \}/);
  assert.match(source, /priceId: planPriceId,/);
  // Checkout and the in-app plan change take the founding price from one
  // helper, so neither can hand it to a workspace that is not a founder.
  assert.match(source, /founder: input\.planTierKey === "PRODUCTION" && \(await isFoundingTenant\(tenant\)\)/);
  assert.match(readFileSync("lib/billing/plan-price.ts", "utf8"), /foundingCheckoutTerms\(args\.interval\)/);
});
