/**
 * Founding 100 workspaces that chose a plan while their free period was still
 * running.
 *
 * Checkout carries the remaining trial into the subscription as `trial_end`
 * (lib/billing/trial-carryover.ts), and the subscription stays `trialing`
 * until then, which the sync reads as ACTIVE. So the trial-expiry sweep, which
 * only reads TRIALING rows, never sees these founders, and their first charge
 * would land on the day the trial had reached when they chose the plan. The
 * founding promise is "free until a client pays you", so this pass moves the
 * Stripe trial end a month at a time on the same terms as the sweep's
 * extendFoundingTrialIfOwed: no client paid yet, never past a year from signup.
 *
 * STRIPE OWNS THE DATE. The decision reads `trial_end` from the subscription
 * itself, not from the row, and the row is only brought into step after Stripe
 * accepts the move. A night that fails halfway leaves Stripe and the row as
 * they were, or Stripe ahead, which the webhook's sync then writes back.
 *
 * A founder on Studio, the founding plan, gets the sweep's "another month on
 * us" email. Its copy names Studio and its founding price, so a founder who
 * chose another plan is moved without it.
 */
import type { PlanTierKey } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { record, str } from "./subscription-sync";
import {
  clientHasPaidAnInvoice,
  decideFoundingExtension,
  FOUNDING_START,
  FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS,
  isFoundingTenant,
} from "./founding";
import { stripeTimestamp } from "./trial-carryover";
import { sendFoundingExtendedEmail } from "./trial-expiry-notice";
import { formatEndDate } from "./trial-expiry-sweep";

/** The slice of the Stripe client this pass needs. A fake satisfies it. */
export interface FoundingTrialStripe {
  subscriptions: {
    retrieve(id: string): PromiseLike<unknown>;
    update(
      id: string,
      params: { trial_end: number; proration_behavior: "none" },
      options: { idempotencyKey: string },
    ): PromiseLike<unknown>;
  };
}

export interface FoundingSubscriptionTrialResult {
  /** Founding workspaces on a subscription whose period ends inside the window. */
  candidates: number;
  /** Stripe trials moved out another month. */
  extended: number;
  failed: number;
}

export interface FoundingSubscriptionTrialHooks {
  /** Replaces the real extension email so a test can watch it. */
  sendExtended?: typeof sendFoundingExtendedEmail;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `stripeClient` is called only when a candidate needs Stripe, so a night with
 * nothing to move never requires billing to be configured.
 */
export async function extendFoundingSubscriptionTrials(
  now: Date,
  stripeClient: () => FoundingTrialStripe,
  hooks: FoundingSubscriptionTrialHooks = {},
): Promise<FoundingSubscriptionTrialResult> {
  // Tenant carries no tenantId column, so this cross-tenant read needs no
  // scope. currentPeriodEnd is the trial end while a subscription is
  // trialing (the sync writes it from Stripe), so the window is a date range.
  const candidates = await prisma.tenant.findMany({
    where: {
      ...EXCLUDING_BASELINE_TENANT,
      status: "ACTIVE",
      stripeSubscriptionId: { not: null },
      cancelAt: null,
      trialEndsAt: { not: null },
      createdAt: { gte: FOUNDING_START },
      currentPeriodEnd: {
        gt: now,
        lte: new Date(now.getTime() + FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS * DAY_MS),
      },
    },
    select: {
      id: true,
      name: true,
      planTier: true,
      createdAt: true,
      trialEndsAt: true,
      stripeSubscriptionId: true,
    },
  });

  let extended = 0;
  let failed = 0;
  for (const tenant of candidates) {
    try {
      if (await extendIfOwed(tenant, now, stripeClient, hooks)) extended++;
    } catch (error) {
      // One workspace that throws is counted and logged; the rest still run.
      failed++;
      logError({ route: "cron/trial-expiry", tenantId: tenant.id }, error);
    }
  }
  return { candidates: candidates.length, extended, failed };
}

async function extendIfOwed(
  tenant: {
    id: string;
    name: string;
    planTier: PlanTierKey;
    createdAt: Date;
    trialEndsAt: Date | null;
    stripeSubscriptionId: string | null;
  },
  now: Date,
  stripeClient: () => FoundingTrialStripe,
  hooks: FoundingSubscriptionTrialHooks,
): Promise<boolean> {
  const subscriptionId = tenant.stripeSubscriptionId;
  if (!subscriptionId || !(await isFoundingTenant(tenant))) return false;
  // ClientInvoice, TenantConfig and Membership are scoped, so the reads run
  // inside the tenant's own scope. Checked before Stripe: a founder whose
  // client has paid is never moved.
  const { clientHasPaid, ianaTimezone, owners } = await withTenant(
    { tenantId: tenant.id },
    async () => {
      const [paid, config, memberships] = await Promise.all([
        clientHasPaidAnInvoice(),
        prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
        prisma.membership.findMany({
          where: { role: "OWNER", status: "ACTIVE" },
          select: { email: true },
        }),
      ]);
      return {
        clientHasPaid: paid,
        ianaTimezone: config?.ianaTimezone ?? null,
        owners: memberships.map((m) => m.email),
      };
    },
  );
  if (clientHasPaid) return false;

  const stripe = stripeClient();
  const subscription = record(await stripe.subscriptions.retrieve(subscriptionId));
  // Only a subscription still in its trial has a first charge to move. One
  // already paying renews as normal, and one set to cancel was the owner's call.
  if (str(subscription.status) !== "trialing") return false;
  if (typeof subscription.cancel_at === "number" || subscription.cancel_at_period_end === true) {
    return false;
  }
  if (typeof subscription.trial_end !== "number") return false;

  const next = decideFoundingExtension({
    createdAt: tenant.createdAt,
    trialEndsAt: new Date(subscription.trial_end * 1000),
    clientHasPaid: false,
    now,
    extendWithinDays: FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS,
  });
  if (!next) return false;

  const trialEnd = stripeTimestamp(next);
  await stripe.subscriptions.update(
    subscriptionId,
    { trial_end: trialEnd, proration_behavior: "none" },
    // One key per target date, so a retried request cannot move it twice.
    { idempotencyKey: `pe-founding-trial:${subscriptionId}:${trialEnd}` },
  );
  // Guarded on the subscription: a workspace that moved to another one in the
  // meantime is left for the sync to settle.
  await prisma.tenant.updateMany({
    where: { id: tenant.id, stripeSubscriptionId: subscriptionId },
    data: { trialEndsAt: next, currentPeriodEnd: next, subscriptionTrialEnd: next },
  });

  if (tenant.planTier === "PRODUCTION") {
    // Courtesy only, as in the sweep: a failed send is logged, and the move
    // stands. The next move is a month out, so nothing resends this one.
    const send = hooks.sendExtended ?? sendFoundingExtendedEmail;
    const result = await send({
      workspaceName: tenant.name,
      endsOn: formatEndDate(next, ianaTimezone ?? "UTC"),
      recipients: owners,
    }).catch((error: unknown) => ({ error: String(error) }));
    if (result === null || result.error) {
      logError(
        { route: "cron/trial-expiry", tenantId: tenant.id },
        new Error(
          result === null
            ? "Founding subscription trial extended but the workspace has no active OWNER to tell"
            : `Founding extension email could not be sent: ${result.error}`,
        ),
      );
    }
  }
  return true;
}
