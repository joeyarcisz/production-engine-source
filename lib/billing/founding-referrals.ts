/**
 * Founding 100 referral months the signup could not grant.
 *
 * A company that takes a founding spot through a founder's link adds a month
 * to that founder's free run (lib/signup/service.ts). Signup settles every
 * referral except two: a referrer on a trialing Stripe subscription, whose
 * trial end Stripe owns and a Stripe call does not belong inside signup's
 * transaction; and a trialing referrer whose compare-and-set lost a race with
 * the nightly sweep moving the same trial end. Both are left with
 * rewardSettledAt null. This pass, run nightly by the trial-expiry cron,
 * settles them.
 *
 * STRIPE OWNS THE DATE. For a referrer on a subscription, the decision reads
 * `trial_end` from the subscription itself, not from the row, and the row is
 * only brought into step after Stripe accepts the move.
 *
 * CLAIM BEFORE STRIPE. Each referral is claimed (rewardSettledAt set) before
 * any Stripe call, so a night that fails after Stripe accepted the move can
 * never ask Stripe to move the same trial twice. The claim is handed back
 * (rewardSettledAt cleared) only while nothing was granted: a lost
 * compare-and-set race with the tenant row, or Stripe rejecting the move
 * before it ran. Once Stripe has accepted the move, the claim stands even if
 * the tenant write after it fails; the webhook's sync repairs the row.
 *
 * Each month granted here gets the same "your link earned a month" email the
 * signup sends (lib/signup/referral-credit.ts), after the month is written.
 */
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { decideReferralReward, isFoundingTenant } from "./founding";
import { record, str } from "./subscription-sync";
import { stripeTimestamp } from "./trial-carryover";
import type { FoundingTrialStripe } from "./founding-subscription-trials";
import { notifyReferralCredit } from "@/lib/signup/referral-credit";
import type { ReferralCredit } from "@/lib/signup/service";

/**
 * The pass is off unless FOUNDING_REFERRAL_PASS_ENABLED=1. The owner turned it
 * off on 2026-09-26 until a founder who already chose a plan exists: it had
 * never run against a real one. Nothing is lost while it is off, because the
 * signup leaves each of those months open, and the cron logs every night that
 * one is waiting. Set the variable in production and redeploy to turn it on.
 */
export function foundingReferralPassEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.FOUNDING_REFERRAL_PASS_ENABLED === "1";
}

/**
 * While the pass is off: how many referrals are waiting on it. Any at all is
 * logged as an error, so a founder owed a month is seen rather than waiting
 * unnoticed, and the log says what turns the pass on.
 */
export async function countOpenFoundingReferrals(): Promise<number> {
  // SignupRequest carries no tenantId column, so this read needs no scope.
  const open = await prisma.signupRequest.count({
    where: { referrerSlug: { not: null }, createdTenantId: { not: null }, rewardSettledAt: null },
  });
  if (open > 0) {
    logError(
      { route: "cron/trial-expiry", step: "founding_referrals_paused" },
      new Error(
        `${open} founding referral month(s) waiting: set FOUNDING_REFERRAL_PASS_ENABLED=1 in production and redeploy to grant them`,
      ),
    );
  }
  return open;
}

/**
 * Per referring workspace slug: how many companies it brought in, and how
 * many of those months still wait on this pass (rewardSettledAt null). The
 * platform Founders table shows both, so a month the paused pass owes is seen.
 */
export function tallyReferrals(
  rows: readonly { referrerSlug: string | null; rewardSettledAt: Date | null }[],
): Map<string, { total: number; waiting: number }> {
  const bySlug = new Map<string, { total: number; waiting: number }>();
  for (const row of rows) {
    if (!row.referrerSlug) continue;
    const entry = bySlug.get(row.referrerSlug) ?? { total: 0, waiting: 0 };
    entry.total++;
    if (!row.rewardSettledAt) entry.waiting++;
    bySlug.set(row.referrerSlug, entry);
  }
  return bySlug;
}

export interface FoundingReferralResult {
  /** Referrals still unsettled when the run began. */
  open: number;
  /** Referrals that granted a free month, on the row or on Stripe. */
  granted: number;
  /** Referrals whose settlement threw. Left open for tomorrow's run. */
  failed: number;
}

export interface FoundingReferralHooks {
  /** Replaces the real credit email so a test can watch it. */
  notify?: typeof notifyReferralCredit;
}

export async function settleFoundingReferrals(
  now: Date,
  stripeClient: () => FoundingTrialStripe,
  hooks: FoundingReferralHooks = {},
): Promise<FoundingReferralResult> {
  // SignupRequest carries no tenantId column, so this cross-tenant read needs
  // no scope.
  const referrals = await prisma.signupRequest.findMany({
    where: { referrerSlug: { not: null }, createdTenantId: { not: null }, rewardSettledAt: null },
    select: { id: true, referrerSlug: true, createdTenantId: true },
    orderBy: { consumedAt: "asc" },
  });

  let granted = 0;
  let failed = 0;
  for (const referral of referrals) {
    let credit: ReferralCredit | null;
    try {
      credit = await settleOne(referral, now, stripeClient);
    } catch (error) {
      // One referral that throws is counted and logged; the rest still run.
      failed++;
      logError({ route: "cron/trial-expiry", referralId: referral.id }, error);
      continue;
    }
    if (!credit) continue;
    granted++;
    // The month is already written, so the email is outside the try above: a
    // failure here must not count the referral as failed. notifyReferralCredit
    // logs its own failures and never throws.
    await (hooks.notify ?? notifyReferralCredit)(credit, referral.createdTenantId ?? "");
  }
  return { open: referrals.length, granted, failed };
}

async function settleOne(
  referral: { id: string; referrerSlug: string | null },
  now: Date,
  stripeClient: () => FoundingTrialStripe,
): Promise<ReferralCredit | null> {
  const referrer = await prisma.tenant.findUnique({
    where: { slug: referral.referrerSlug ?? "" },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      createdAt: true,
      trialEndsAt: true,
      stripeSubscriptionId: true,
    },
  });

  if (!referrer || !referrer.trialEndsAt || !(await isFoundingTenant(referrer))) {
    await settle(referral.id, now);
    return null;
  }

  const credit = (freeUntil: Date): ReferralCredit => ({
    tenantId: referrer.id,
    tenantName: referrer.name,
    tenantSlug: referrer.slug,
    freeUntil,
  });

  if (referrer.status === "TRIALING" && !referrer.stripeSubscriptionId) {
    const next = decideReferralReward({
      createdAt: referrer.createdAt,
      trialEndsAt: referrer.trialEndsAt,
      now,
    });
    return prisma.$transaction(async (tx) => {
      const claimed = await tx.signupRequest.updateMany({
        where: { id: referral.id, rewardSettledAt: null },
        data: { rewardSettledAt: now },
      });
      if (claimed.count !== 1) return null;
      if (!next) return null;
      const moved = await tx.tenant.updateMany({
        where: {
          id: referrer.id,
          status: "TRIALING",
          stripeSubscriptionId: null,
          trialEndsAt: referrer.trialEndsAt,
        },
        data: { trialEndsAt: next },
      });
      if (moved.count !== 1) {
        // Lost the race with the nightly sweep. Nothing was granted, so hand
        // the claim back: tomorrow's run reads the referral again.
        await tx.signupRequest.updateMany({
          where: { id: referral.id },
          data: { rewardSettledAt: null },
        });
        return null;
      }
      return credit(next);
    });
  }

  if (referrer.status === "ACTIVE" && referrer.stripeSubscriptionId) {
    const claimed = await prisma.signupRequest.updateMany({
      where: { id: referral.id, rewardSettledAt: null },
      data: { rewardSettledAt: now },
    });
    if (claimed.count !== 1) return null;

    const subscriptionId = referrer.stripeSubscriptionId;
    let stripeMoved = false;
    try {
      const stripe = stripeClient();
      const subscription = record(await stripe.subscriptions.retrieve(subscriptionId));
      // Only a subscription still in its trial has a first charge to move.
      // One already paying renews as normal, and one set to cancel was the
      // owner's call: nothing is owed either way.
      if (str(subscription.status) !== "trialing") return null;
      if (
        typeof subscription.cancel_at === "number" ||
        subscription.cancel_at_period_end === true ||
        typeof subscription.trial_end !== "number"
      ) {
        return null;
      }

      const next = decideReferralReward({
        createdAt: referrer.createdAt,
        trialEndsAt: new Date(subscription.trial_end * 1000),
        now,
      });
      if (!next) return null;

      const trialEnd = stripeTimestamp(next);
      await stripe.subscriptions.update(
        subscriptionId,
        { trial_end: trialEnd, proration_behavior: "none" },
        // One key per target date, so a retried request cannot move it twice.
        { idempotencyKey: `pe-founding-referral:${referral.id}:${trialEnd}` },
      );
      stripeMoved = true;

      await prisma.tenant.updateMany({
        where: { id: referrer.id, stripeSubscriptionId: subscriptionId },
        data: { trialEndsAt: next, currentPeriodEnd: next, subscriptionTrialEnd: next },
      });
      return credit(next);
    } catch (error) {
      if (!stripeMoved) {
        // Stripe never accepted the move, so nothing is owed yet. Hand the
        // claim back; tomorrow's run reads the referral again.
        await prisma.signupRequest.updateMany({
          where: { id: referral.id },
          data: { rewardSettledAt: null },
        });
      }
      // Once Stripe accepted the move, the claim stands: handing it back here
      // would grant the month twice on a retry. The webhook's sync repairs
      // the row if the write above is what threw.
      throw error;
    }
  }

  await settle(referral.id, now);
  return null;
}

async function settle(id: string, now: Date): Promise<void> {
  await prisma.signupRequest.updateMany({
    where: { id, rewardSettledAt: null },
    data: { rewardSettledAt: now },
  });
}
