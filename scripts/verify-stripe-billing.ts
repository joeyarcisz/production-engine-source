/**
 * Read-only Stripe sandbox verification. Retrieves the configured Price rows
 * and rejects live keys so this command cannot alter or inspect production.
 */
import {
  configuredExtraOperatorPriceId,
  configuredPlanPriceId,
  EXTRA_OPERATOR_MONTHLY_CENTS,
  EXTRA_OPERATOR_YEARLY_CENTS,
  PUBLIC_PLANS,
  type BillingInterval,
} from "../lib/billing/catalog";
import { getStripeClient } from "../lib/billing/stripe";

async function verifyPrice(
  label: string,
  priceId: string | null,
  interval: BillingInterval,
  expectedCents: number,
) {
  if (!priceId) throw new Error(`${label} ${interval}: Price id is not configured.`);
  const price = await getStripeClient().prices.retrieve(priceId);
  const expectedInterval = interval === "monthly" ? "month" : "year";
  if (!price.active) throw new Error(`${label} ${interval}: ${priceId} is inactive.`);
  if (price.currency !== "usd") throw new Error(`${label} ${interval}: currency must be usd.`);
  if (price.unit_amount !== expectedCents) {
    throw new Error(`${label} ${interval}: expected ${expectedCents} cents, got ${price.unit_amount}.`);
  }
  if (price.recurring?.interval !== expectedInterval) {
    throw new Error(`${label} ${interval}: expected recurring interval ${expectedInterval}.`);
  }
  console.log(`ok ${label} ${interval}: ${price.id}`);
}

async function main() {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!key.startsWith("sk_test_")) {
    throw new Error("smoke:billing requires a Stripe sandbox key beginning with sk_test_.");
  }
  for (const plan of PUBLIC_PLANS) {
    await verifyPrice(
      plan.name,
      configuredPlanPriceId(plan.key, "monthly"),
      "monthly",
      plan.monthlyCents,
    );
    await verifyPrice(
      plan.name,
      configuredPlanPriceId(plan.key, "yearly"),
      "yearly",
      plan.yearlyCents,
    );
  }
  await verifyPrice(
    "Extra operator",
    configuredExtraOperatorPriceId("monthly"),
    "monthly",
    EXTRA_OPERATOR_MONTHLY_CENTS,
  );
  await verifyPrice(
    "Extra operator",
    configuredExtraOperatorPriceId("yearly"),
    "yearly",
    EXTRA_OPERATOR_YEARLY_CENTS,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
