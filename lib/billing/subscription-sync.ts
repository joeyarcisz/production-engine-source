/**
 * Stripe is the source of truth for a workspace's subscription, and this is
 * the one function that reads it back.
 *
 * Webhook payloads are facts about the past, delivered in no guaranteed order
 * and sometimes not at all (Stripe stops retrying after about three days).
 * Writing tenant status straight from a payload means the LAST event to arrive
 * wins, not the latest state, and a webhook outage leaves a paying workspace
 * locked or a canceled one open forever. syncTenantBilling() lists the
 * customer's subscriptions, picks the one that governs, and writes that. It is
 * called from four places that all want the same answer:
 *
 *   - lib/billing/stripe-webhook.ts, where the event is only the trigger;
 *   - app/api/cron/billing-reconcile, which heals anything a webhook missed;
 *   - lib/billing/checkout.ts, before a second subscription can be sold;
 *   - the settings page on return from Checkout, so a customer who just paid
 *     never looks at a locked workspace while the webhook is in flight.
 *
 * FAIL TOWARD THE CUSTOMER. A Stripe read that throws propagates and writes
 * nothing, so an outage can never downgrade a workspace. A customer with no
 * subscriptions is left exactly as it was: a free trial is governed by
 * trialEndsAt (lib/billing/trial-expiry.ts), not by the absence of a purchase.
 */
import type { PlanTierKey, TenantStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { logError } from "../logger";
import {
  configuredPlanPriceId,
  isConfiguredExtraOperatorPriceId,
  PAID_PLAN_KEYS,
} from "./catalog";
import { planTierKeyForPriceId } from "./plan-tiers";
import { landOnFree } from "./free-plan";
import { isConfiguredFoundingPriceId } from "./founding-price";
import { portalFitInput } from "./portal-fit";
import { teamFitsPlan } from "./portal-plans";
import { withTenant } from "../tenant-context";

/** The slice of the Stripe client this module reads. A fake satisfies it. */
export interface StripeBillingReader {
  subscriptions: {
    list(params: {
      customer: string;
      status: "all";
      limit: number;
    }): PromiseLike<{ data: unknown[] }>;
  };
  /** Reads a disputed charge back for its customer (lib/billing/stripe-webhook.ts). */
  charges?: {
    retrieve(id: string): PromiseLike<unknown>;
  };
  /** Reads a credit pack's payment back for the workspace in its metadata (stripe-webhook.ts). */
  paymentIntents?: {
    retrieve(id: string): PromiseLike<unknown>;
  };
}

export function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function mapSubscriptionStatus(stripeStatus: string): TenantStatus | null {
  switch (stripeStatus) {
    case "active":
    case "trialing":
      return "ACTIVE";
    case "past_due":
    case "incomplete":
      return "PAST_DUE";
    case "unpaid":
    case "paused":
      return "SUSPENDED";
    case "canceled":
    case "incomplete_expired":
      return "CANCELED";
    default:
      return null;
  }
}

export function subscriptionItems(obj: Record<string, unknown>) {
  const data = record(obj.items).data;
  if (!Array.isArray(data)) return [];
  return data.map(record).map((item) => ({
    priceId: str(record(item.price).id),
    quantity: typeof item.quantity === "number" ? Math.max(0, Math.floor(item.quantity)) : 0,
    currentPeriodEnd:
      typeof item.current_period_end === "number" ? item.current_period_end : undefined,
  }));
}

export async function planTierForPrice(priceId: string | undefined): Promise<PlanTierKey | undefined> {
  if (!priceId) return undefined;
  // The founding rate is Studio at its own price (lib/billing/founding-price.ts).
  if (isConfiguredFoundingPriceId(priceId)) return "PRODUCTION";
  // Every plan that can be sold, not only the ones the public site shows: a
  // Solo subscription has to resolve to SOLO before Solo is on /pricing.
  const configured = PAID_PLAN_KEYS.find(
    (key) =>
      configuredPlanPriceId(key, "monthly") === priceId ||
      configuredPlanPriceId(key, "yearly") === priceId,
  );
  if (configured) return configured;
  const tiers = await prisma.planTier.findMany();
  return planTierKeyForPriceId(tiers, priceId) ?? undefined;
}


export type BillingSyncOutcome =
  | { synced: true; status: TenantStatus; subscriptionId: string }
  | { synced: false; reason: "tenant_not_found" | "no_customer" | "no_subscription" };

/**
 * Which subscription governs the workspace. Paying beats dunning beats locked
 * beats dead, and within a rank the newest wins, so a customer who canceled
 * and came back is judged on the subscription they came back with.
 */
const STATUS_RANK: Record<TenantStatus, number> = {
  ACTIVE: 4,
  PAST_DUE: 3,
  SUSPENDED: 2,
  CANCELED: 1,
  TRIALING: 0,
  // Stripe never reports FREE; it is listed only so the table is complete. A
  // canceled subscription becomes FREE below, after ranking.
  FREE: 0,
  // Never reported by Stripe either: a workspace waits here only until its
  // first Checkout completes, which reports active.
  AWAITING_PAYMENT: 0,
};

const NEVER_STARTED = new Set(["incomplete", "incomplete_expired"]);

export async function syncTenantBilling(
  tenantId: string,
  stripe: StripeBillingReader,
): Promise<BillingSyncOutcome> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, stripeCustomerId: true, planTier: true },
  });
  if (!tenant) return { synced: false, reason: "tenant_not_found" };
  if (!tenant.stripeCustomerId) return { synced: false, reason: "no_customer" };

  const listed = await stripe.subscriptions.list({
    customer: tenant.stripeCustomerId,
    status: "all",
    limit: 100,
  });
  const ranked = listed.data
    .map(record)
    // `incomplete` is a first payment that has not happened. It is an attempt,
    // not a subscription, and Stripe expires it within a day. Letting it
    // govern would move a free trial into dunning for opening a payment page.
    .filter((sub) => !NEVER_STARTED.has(str(sub.status) ?? ""))
    .map((sub) => ({
      sub,
      id: str(sub.id),
      status: mapSubscriptionStatus(str(sub.status) ?? ""),
      created: typeof sub.created === "number" ? sub.created : 0,
    }))
    .filter(
      (entry): entry is typeof entry & { id: string; status: TenantStatus } =>
        Boolean(entry.id && entry.status),
    )
    .sort(
      (a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status] || b.created - a.created,
    );
  const governing = ranked[0];
  if (!governing) return { synced: false, reason: "no_subscription" };

  const paying = ranked.filter((entry) => entry.status === "ACTIVE" || entry.status === "PAST_DUE");
  if (paying.length > 1) {
    // Checkout refuses to sell a second subscription, so this means one was
    // created by hand or slipped a race. The customer is being billed twice
    // and only a person can decide which to refund.
    logError(
      { route: "billing/subscription-sync", tenantId },
      new Error(
        `Workspace has ${paying.length} paying Stripe subscriptions: ${paying.map((e) => e.id).join(", ")}`,
      ),
    );
  }

  const items = subscriptionItems(governing.sub);
  let planTier: PlanTierKey | undefined;
  for (const item of items) {
    if (!item.priceId || isConfiguredExtraOperatorPriceId(item.priceId)) continue;
    planTier = await planTierForPrice(item.priceId);
    if (planTier) break;
  }
  const extraSeatCount = items
    .filter((item) => item.priceId && isConfiguredExtraOperatorPriceId(item.priceId))
    .reduce((sum, item) => sum + item.quantity, 0);
  const planPriceIds = items
    .map((item) => item.priceId)
    .filter((id): id is string => Boolean(id) && !isConfiguredExtraOperatorPriceId(id as string));
  if (!planTier && planPriceIds.length > 0) {
    // A price nothing maps (a new Stripe price with no variable, or one made
    // by hand) leaves the workspace on its old plan without a word. Say so,
    // because the plan gates read that stale plan.
    logError(
      { route: "billing/subscription-sync", tenantId },
      new Error(`Subscription ${governing.id} has no price that maps to a plan: ${planPriceIds.join(", ")}`),
    );
  }
  const periodEndSeconds =
    typeof governing.sub.current_period_end === "number"
      ? governing.sub.current_period_end
      : items.find((item) => item.currentPeriodEnd)?.currentPeriodEnd;

  // The portal schedules a cancellation with cancel_at (newer API versions)
  // or cancel_at_period_end (older). Either way the workspace stays paid
  // until then, so the status alone cannot tell the customer it is ending.
  const cancelAtSeconds =
    governing.status !== "ACTIVE" && governing.status !== "PAST_DUE" && governing.status !== "TRIALING"
      ? undefined
      : typeof governing.sub.cancel_at === "number"
        ? governing.sub.cancel_at
        : governing.sub.cancel_at_period_end
          ? periodEndSeconds
          : undefined;

  // A plan chosen during the free trial carries the days left as the
  // subscription's own trial (lib/billing/trial-carryover.ts), which reads as
  // ACTIVE. Recorded so the AI ceiling keeps it on the trial budget until it
  // pays, and cleared once Stripe says it is anything but trialing.
  const trialEndSeconds =
    str(governing.sub.status) === "trialing" && typeof governing.sub.trial_end === "number"
      ? governing.sub.trial_end
      : undefined;

  const data = {
    cancelAt: cancelAtSeconds ? new Date(cancelAtSeconds * 1000) : null,
    subscriptionTrialEnd: trialEndSeconds ? new Date(trialEndSeconds * 1000) : null,
    stripeSubscriptionId: governing.id,
    ...(items.length > 0 ? { extraSeatCount } : {}),
    ...(periodEndSeconds ? { currentPeriodEnd: new Date(periodEndSeconds * 1000) } : {}),
  };

  /* A subscription that ended, with nothing paying or owed behind it, lands
     the workspace on Free (lib/billing/free-plan.ts), or read-only CANCELED
     when every Free spot is taken. Decided here, after ranking, rather than in
     mapSubscriptionStatus: the ranking still has to see CANCELED as dead so a
     live subscription beats it. The subscription id stays on the row, and
     checkout treats FREE like CANCELED, so the customer can buy a plan again.
     A workspace the idle sweep released (lib/billing/free-idle.ts) stays
     released: its old subscription ended long ago, and landing it on Free here
     would hand back the spot the release freed, every night the reconcile ran.
     Only its owner reopens it, or a plan purchase replaces it. */
  if (governing.status === "CANCELED") {
    const landing = await landOnFree({
      tenantId: tenant.id,
      where: { freeReleasedAt: null },
      overflowStatus: "CANCELED",
      data,
    });
    if (landing === "unchanged") {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { ...data, status: "SUSPENDED", planTier: "FREE" },
      });
      return { synced: true, status: "SUSPENDED", subscriptionId: governing.id };
    }
    return {
      synced: true,
      status: landing === "free" ? "FREE" : "CANCELED",
      subscriptionId: governing.id,
    };
  }

  await prisma.tenant.update({
    where: { id: tenant.id },
    data: {
      ...data,
      // A new paid period supersedes a prior idle Free release.
      ...(governing.status === "ACTIVE"
        ? { freeReleasedAt: null, freeIdleWarnedAt: null, freeSince: null }
        : {}),
      status: governing.status,
      ...(planTier ? { planTier } : {}),
    },
  });
  if (planTier && planTier !== tenant.planTier && planTier !== "FREE") {
    await flagPlanChangeOverCapacity(tenant.id, planTier, governing.id);
  }
  return { synced: true, status: governing.status, subscriptionId: governing.id };
}

/* The portal only lists plans the team fits when it opens
   (lib/billing/portal-plans.ts), but a team can invite people in the same
   session and then switch down. Billing is never changed here; the plan
   change is flagged for a person to look at. A failure to check is logged
   too and never fails the sync. */
async function flagPlanChangeOverCapacity(
  tenantId: string,
  planTier: Exclude<PlanTierKey, "FREE">,
  subscriptionId: string,
): Promise<void> {
  try {
    const fit = await withTenant({ tenantId }, () => portalFitInput(tenantId));
    if (teamFitsPlan(planTier, fit)) return;
    logError(
      { route: "billing/subscription-sync", tenantId },
      new Error(
        `Plan changed to ${planTier} on ${subscriptionId} with ${fit.usedSeats} seats used, ${fit.extraSeats} extra and ${fit.liveJobs} live jobs, more than it includes.`,
      ),
    );
  } catch (error) {
    logError({ route: "billing/subscription-sync", tenantId }, error);
  }
}
