import type { PlanTierKey } from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { allowsExtraSeats, configuredExtraOperatorPriceId, type BillingInterval } from "./catalog";
import { BillingConfigurationError, getBillingAppUrl, getStripeClient } from "./stripe";
import { syncTenantBilling } from "./subscription-sync";
import { isFoundingTenant } from "./founding";
import { planPriceTerms } from "./plan-price";
import { renewalTerms } from "./renewal-terms";
import { checkoutTrialEnd, stripeTimestamp } from "./trial-carryover";

export class BillingConflictError extends Error {
  readonly httpStatus = 409;

  constructor(message: string) {
    super(message);
    this.name = "BillingConflictError";
  }
}

export interface CheckoutInput {
  tenantId: string;
  email: string;
  planTierKey: PlanTierKey;
  interval: BillingInterval;
  idempotencyKey: string;
}

export async function createSubscriptionCheckout(input: CheckoutInput): Promise<string> {
  const [tenant, selectedTier, activeSeats, pendingInvites] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: input.tenantId },
      select: {
        id: true,
        name: true,
        status: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        createdAt: true,
        trialEndsAt: true,
        // A granted founder has no trial to derive from: the grant is the proof.
        foundingGrantedAt: true,
        freeReleasedAt: true,
      },
    }),
    prisma.planTier.findUnique({ where: { key: input.planTierKey } }),
    prisma.membership.count({ where: { status: "ACTIVE", billable: true } }),
    prisma.membershipInvite.count({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    }),
  ]);

  if (!tenant || !selectedTier) throw new BillingConflictError("Billing account not found.");
  // A workspace on Free keeps its ended subscription's id (lib/billing/
  // subscription-sync.ts), so it is as free to buy a plan as a CANCELED one,
  // and so is a Free workspace released for being idle (lib/billing/free-idle.ts).
  if (
    tenant.stripeSubscriptionId &&
    tenant.status !== "CANCELED" &&
    tenant.status !== "FREE" &&
    !tenant.freeReleasedAt
  ) {
    throw new BillingConflictError(
      "This workspace already has a subscription. To change it, use Manage billing in Plan & Billing.",
    );
  }

  /* Founding 100: Studio at $199 a month for life. The founding price is its
     own Stripe price (lib/billing/founding-price.ts), so extra seats bill at
     their own price and the rate stays with Studio if the founder changes plan.
     Until that price exists the First Ignition discount takes 50% off list. */
  const terms = planPriceTerms({
    planTierKey: input.planTierKey,
    interval: input.interval,
    tier: selectedTier,
    founder: input.planTierKey === "PRODUCTION" && (await isFoundingTenant(tenant)),
  });
  const planPriceId = terms.priceId;
  const discounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined = terms.coupon
    ? [{ coupon: terms.coupon }]
    : undefined;

  const usedSeats = activeSeats + pendingInvites;
  const extraSeats = Math.max(0, usedSeats - selectedTier.seatLimit);
  // The plan sells no extra seats. Its seats are unlimited, so this only
  // fires if a plan row is ever given a real seat cap again.
  if (extraSeats > 0 && !allowsExtraSeats(input.planTierKey)) {
    throw new BillingConflictError(
      `${selectedTier.name} is for ${selectedTier.seatLimit} user and this workspace has ${usedSeats}, counting open invites. Remove members or invites first.`,
    );
  }
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: planPriceId, quantity: 1 },
  ];
  if (extraSeats > 0) {
    const extraPriceId = configuredExtraOperatorPriceId(input.interval);
    if (!extraPriceId) {
      throw new BillingConfigurationError(
        "The extra-operator Stripe Price is required for this workspace size.",
      );
    }
    lineItems.push({ price: extraPriceId, quantity: extraSeats });
  }

  const stripe = getStripeClient();
  const customerId = await ensureStripeCustomer(stripe, tenant, input.email);
  await assertNoSubscriptionInFlight(stripe, tenant.id, customerId);

  const appUrl = getBillingAppUrl();
  const metadata = {
    productionEngineTenantId: tenant.id,
    planTierKey: input.planTierKey,
    billingInterval: input.interval,
    priceId: planPriceId,
  };
  // A trial with days left carries them over: Checkout takes the card now and
  // the first charge lands when the trial was going to end anyway. The
  // subscription is `trialing` until then, which the sync reads as ACTIVE.
  const trialEnd = checkoutTrialEnd(tenant, new Date());
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      // Cards only, as for credit packs (lib/billing/credit-packs.ts): a failed
      // or returned bank debit carries a Stripe fee with nothing collected.
      payment_method_types: ["card"],
      client_reference_id: tenant.id,
      customer: customerId,
      line_items: lineItems,
      ...(discounts ? { discounts } : {}),
      billing_address_collection: "required",
      custom_text: { submit: { message: renewalTerms(input.interval, trialEnd !== null) } },
      success_url: `${appUrl}/app/settings?billing=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/pricing?billing=canceled`,
      metadata,
      subscription_data: {
        metadata,
        ...(trialEnd ? { trial_end: stripeTimestamp(trialEnd) } : {}),
      },
    },
    { idempotencyKey: `pe-checkout:${tenant.id}:${input.idempotencyKey}` },
  );

  if (!session.url) throw new BillingConflictError("Stripe did not return a Checkout URL.");
  return session.url;
}

/**
 * One Stripe customer per workspace, created BEFORE Checkout and written to
 * the tenant row. Letting Checkout mint the customer meant the id only reached
 * the database when a webhook landed, so every checkout started before then
 * minted another customer, and nothing could ask Stripe what this workspace
 * already owns. The idempotency key makes two concurrent first checkouts
 * resolve to the same customer.
 */
export async function ensureStripeCustomer(
  stripe: Stripe,
  tenant: { id: string; name: string; stripeCustomerId: string | null },
  email: string,
): Promise<string> {
  if (tenant.stripeCustomerId) return tenant.stripeCustomerId;
  const customer = await stripe.customers.create(
    { email, name: tenant.name, metadata: { productionEngineTenantId: tenant.id } },
    { idempotencyKey: `pe-customer:${tenant.id}` },
  );
  await prisma.tenant.updateMany({
    where: { id: tenant.id, stripeCustomerId: null },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

const DEAD_SUBSCRIPTION_STATUSES = new Set(["canceled", "incomplete_expired"]);

/**
 * The database pointer is only as fresh as the last webhook, so the guard
 * against selling a second subscription asks Stripe directly. Two things can
 * be in flight: a subscription that already exists (the webhook has not
 * landed, or never did), and another open Checkout page in a second tab. The
 * first heals the tenant row and refuses; the second is expired so only the
 * newest page can take a payment.
 */
export async function assertNoSubscriptionInFlight(
  stripe: Stripe,
  tenantId: string,
  customerId: string,
): Promise<void> {
  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 100,
  });
  if (subscriptions.data.some((sub) => !DEAD_SUBSCRIPTION_STATUSES.has(sub.status))) {
    await syncTenantBilling(tenantId, stripe);
    throw new BillingConflictError(
      "This workspace already has a subscription. To change it, use Manage billing in Plan & Billing.",
    );
  }
  const open = await stripe.checkout.sessions.list({
    customer: customerId,
    status: "open",
    limit: 100,
  });
  for (const session of open.data) {
    await stripe.checkout.sessions.expire(session.id);
  }
}
