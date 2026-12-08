/**
 * Change a workspace's plan from Plan & Billing, for the subscriptions the
 * Stripe portal cannot change.
 *
 * A team with extra seats has two items on its subscription (the plan and the
 * seats), and Stripe's portal refuses any plan change on a subscription with
 * more than one item. So that team could not move up or down at all. This
 * swaps the plan price and sets the seat count in one update, with the same
 * rules Checkout uses: seats are the members plus open invites beyond what
 * the plan includes, Solo sells none, and the team's live jobs must fit.
 *
 * Unlike the portal's floors (lib/billing/portal-plans.ts), a downgrade is
 * allowed when the team needs more seats on the smaller plan, because this
 * buys them: Studio with five people can become Producer with four add-on
 * seats. The change is invoiced at once, as the portal does, and when a card
 * is declined Stripe holds the change until the invoice is paid, so a failed
 * upgrade never leaves the bigger plan applied and unpaid. Included AI credits
 * still arrive with the new plan's first full month (lib/ai/credits.ts).
 */
import type Stripe from "stripe";
import { PLATFORM_INTAKE_EMAIL } from "@/lib/platform/mail";
import { prisma } from "@/lib/prisma";
import {
  allowsExtraSeats,
  configuredExtraOperatorPriceId,
  isConfiguredExtraOperatorPriceId,
  PLAN_CATALOG,
  type BillingInterval,
  type PaidPlanKey,
} from "./catalog";
import { BillingConflictError } from "./checkout";
import { isFoundingTenant } from "./founding";
import { planPriceTerms } from "./plan-price";
import { portalFitInput } from "./portal-fit";
import { BillingConfigurationError, getStripeClient } from "./stripe";
import { planTierForPrice, syncTenantBilling } from "./subscription-sync";

export interface PlanChangeInput {
  tenantId: string;
  planTierKey: PaidPlanKey;
  idempotencyKey: string;
}

export type PlanChangeOutcome =
  | { status: "changed"; planTierKey: PaidPlanKey; extraSeats: number }
  /** The card needs another step or was declined. Nothing changed until the invoice is paid. */
  | { status: "payment_pending" };

interface ClassifiedItems {
  plan: { id: string; priceId: string; tier: PaidPlanKey; interval: BillingInterval };
  seats: { id: string; quantity: number } | null;
}

/** The plan item and the seat item, or a refusal when anything else is on the subscription. */
async function classifyItems(subscription: Stripe.Subscription): Promise<ClassifiedItems> {
  let plan: ClassifiedItems["plan"] | null = null;
  let seats: ClassifiedItems["seats"] = null;
  for (const item of subscription.items.data) {
    const priceId = item.price.id;
    if (isConfiguredExtraOperatorPriceId(priceId) && !seats) {
      seats = { id: item.id, quantity: item.quantity ?? 0 };
      continue;
    }
    const tier = await planTierForPrice(priceId);
    const interval = item.price.recurring?.interval;
    if (!plan && tier && tier !== "FREE" && (interval === "month" || interval === "year")) {
      plan = { id: item.id, priceId, tier, interval: interval === "month" ? "monthly" : "yearly" };
      continue;
    }
    // An item this code does not recognize is never dropped or repriced.
    throw new BillingConflictError(
      `This subscription has a charge Plan & Billing cannot change. Use Manage billing, or email ${PLATFORM_INTAKE_EMAIL}.`,
    );
  }
  if (!plan) {
    throw new BillingConflictError("This subscription has no Production Engine plan on it to change.");
  }
  return { plan, seats };
}

/** Only the subscription calls this makes; tests pass a fake. */
export type PlanChangeStripe = Pick<Stripe, "subscriptions">;

export async function changeSubscriptionPlan(
  input: PlanChangeInput,
  stripe: PlanChangeStripe = getStripeClient(),
): Promise<PlanChangeOutcome> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    select: {
      id: true,
      status: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
      createdAt: true,
      trialEndsAt: true,
      foundingGrantedAt: true,
    },
  });
  if (!tenant?.stripeCustomerId || !tenant.stripeSubscriptionId) {
    throw new BillingConflictError("This workspace has no subscription to change. Choose a plan instead.");
  }

  const subscription = await stripe.subscriptions.retrieve(tenant.stripeSubscriptionId);
  const customerId =
    typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  if (customerId !== tenant.stripeCustomerId) {
    throw new BillingConflictError("This subscription does not belong to this workspace.");
  }
  if (subscription.status === "past_due" || subscription.status === "unpaid") {
    throw new BillingConflictError("Pay the open invoice in Manage billing before changing plans.");
  }
  if (subscription.status !== "active" && subscription.status !== "trialing") {
    throw new BillingConflictError("This subscription has ended. Choose a plan instead.");
  }
  if (subscription.pending_update) {
    throw new BillingConflictError(
      "A plan change is waiting on a payment. Finish it in Manage billing before starting another.",
    );
  }

  const { plan, seats } = await classifyItems(subscription);
  const target = input.planTierKey;
  const fit = await portalFitInput(tenant.id);
  const limits = fit.limits[target];
  const targetName = PLAN_CATALOG[target].name;

  if (limits.activeProjectLimit != null && fit.liveJobs > limits.activeProjectLimit) {
    throw new BillingConflictError(
      `${targetName} allows ${limits.activeProjectLimit} live production${limits.activeProjectLimit === 1 ? "" : "s"} and this workspace has ${fit.liveJobs}. Wrap or close productions first.`,
    );
  }
  if (!allowsExtraSeats(target) && fit.usedSeats > limits.includedSeats) {
    throw new BillingConflictError(
      `${targetName} is for ${limits.includedSeats} user and this workspace has ${fit.usedSeats}, counting open invites. Remove members or invites first.`,
    );
  }
  const extraSeats = allowsExtraSeats(target) ? Math.max(0, fit.usedSeats - limits.includedSeats) : 0;

  /* Staying on the same plan keeps the price the subscription already has, so
     changing only the seat count never moves a customer off an older price or
     the founding one. A different plan sells at today's price for it. */
  let planPriceId = plan.priceId;
  if (target !== plan.tier) {
    const tier = await prisma.planTier.findUnique({
      where: { key: target },
      select: { name: true, stripePriceIdMonthly: true, stripePriceIdYearly: true },
    });
    const terms = planPriceTerms({
      planTierKey: target,
      interval: plan.interval,
      tier: tier ?? { name: targetName, stripePriceIdMonthly: null, stripePriceIdYearly: null },
      founder: target === "PRODUCTION" && (await isFoundingTenant(tenant)),
    });
    if (terms.coupon) {
      throw new BillingConfigurationError("The founding Studio price is not configured.");
    }
    planPriceId = terms.priceId;
  }

  const currentExtra = seats?.quantity ?? 0;
  if (planPriceId === plan.priceId && extraSeats === currentExtra) {
    throw new BillingConflictError(`This workspace is already on ${targetName} with these seats.`);
  }

  const items: Stripe.SubscriptionUpdateParams.Item[] = [{ id: plan.id, price: planPriceId }];
  if (seats) {
    items.push(extraSeats > 0 ? { id: seats.id, quantity: extraSeats } : { id: seats.id, deleted: true });
  } else if (extraSeats > 0) {
    const seatPriceId = configuredExtraOperatorPriceId(plan.interval);
    if (!seatPriceId) {
      throw new BillingConfigurationError("The extra-operator Stripe Price is required for this workspace size.");
    }
    items.push({ price: seatPriceId, quantity: extraSeats });
  }

  const updated = await stripe.subscriptions.update(
    subscription.id,
    {
      items,
      // As the portal does: charge or credit the difference now.
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
    },
    { idempotencyKey: `pe-plan-change:${tenant.id}:${input.idempotencyKey}` },
  );
  if (updated.pending_update) return { status: "payment_pending" };

  await syncTenantBilling(tenant.id, stripe);
  return { status: "changed", planTierKey: target, extraSeats };
}
