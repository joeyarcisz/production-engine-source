import type { PlanTierKey } from "@prisma/client";
import { PUBLIC_PLANS, publicPlan, type BillingInterval } from "./catalog";

/**
 * A plan picked on /pricing by someone who is not signed in yet.
 *
 * Checkout needs a workspace, so the choice has to survive the whole road to
 * one: /pricing, /signup, the emailed confirmation link, and the confirm
 * button. It rides that road as two query parameters, `plan` and `interval`,
 * and every stop reads them back through parsePlanIntent. Nothing stores it:
 * the link in the email carries it, so it survives the customer opening that
 * email on another device.
 */
export interface PlanIntent {
  planTierKey: PlanTierKey;
  interval: BillingInterval;
}

const INTERVALS: readonly BillingInterval[] = ["monthly", "yearly"];

/**
 * Both halves or nothing. An unknown plan, an unknown interval, a repeated
 * parameter (an array) or a missing half all read as no choice at all, so a
 * mangled link falls back to the ordinary signup instead of opening a checkout
 * nobody picked.
 */
export function parsePlanIntent(plan: unknown, interval: unknown): PlanIntent | null {
  const planTierKey = PUBLIC_PLANS.find((candidate) => candidate.key === plan)?.key;
  const billingInterval = INTERVALS.find((candidate) => candidate === interval);
  if (!planTierKey || !billingInterval) return null;
  return { planTierKey, interval: billingInterval };
}

/** `path` with the choice attached, or `path` untouched when there is none. */
export function withPlanIntent(path: string, intent: PlanIntent | null): string {
  if (!intent) return path;
  const query = new URLSearchParams({ plan: intent.planTierKey, interval: intent.interval });
  return `${path}${path.includes("?") ? "&" : "?"}${query}`;
}

/** "the Production Engine plan, billed monthly", in the plan name /pricing shows. */
export function planIntentLabel(intent: PlanIntent): string {
  return `the ${publicPlan(intent.planTierKey).name} plan, billed ${intent.interval}`;
}

/**
 * Where a plan button sends the browser once /api/stripe/checkout has
 * answered, or null when there is nowhere to go and the button shows the
 * error instead. A 401 means nobody is signed in, and someone choosing a plan
 * while signed out most likely has no account yet, so they go to signup with
 * the choice attached rather than to a sign-in form that forgets it.
 */
export function checkoutDestination(
  intent: PlanIntent,
  answer: { ok: boolean; status: number; url?: string },
): string | null {
  if (answer.status === 401) return withPlanIntent("/signup", intent);
  return answer.ok && answer.url ? answer.url : null;
}
