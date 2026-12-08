/**
 * Which paid features a workspace's plan includes. One check, read where each
 * feature's connection or credential is loaded, so a downgraded workspace's
 * existing QuickBooks link, bank connection, API keys and connected assistants
 * stop working the moment the plan stops carrying them. Nothing is deleted:
 * the connection stays on file, and data already pulled in stays readable.
 *
 *  - QuickBooks: the plan (SOLO) and the retired tiers above it.
 *  - The bank feed: the same, on a plan that has paid. Plaid bills for every
 *    connected bank each month, so a trial or an unpaid workspace never runs
 *    one (pricing must cost the owner nothing), and lib/plaid.ts caps how many
 *    banks a workspace connects.
 *  - The Claude connector and the API: the same as QuickBooks.
 *
 * WHO IS NOT HELD TO A TIER. A workspace the owner comped by name in
 * PE_AI_COMP_BUDGETS gets every feature. A workspace the owner set up by hand
 * (scripts/provision-user.ts) is ACTIVE with no subscription; nothing a
 * customer does lands there, because the Stripe sync writes the subscription
 * with the status (lib/billing/subscription-sync.ts). Its stored tier is not a
 * plan anyone chose, so it keeps every feature but the bank feed, which costs
 * money whoever holds it.
 */
import type { PlanTierKey, TenantStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isWritable } from "@/lib/billing/enforcement";
import { parseCompBudgets } from "@/lib/ai/spend-policy";
import { minimumPlanTier, tierIncludes, type PlanFeature } from "@/lib/billing/plan-feature-tiers";
import { THE_PLAN } from "@/lib/billing/catalog";

export { minimumPlanTier, type PlanFeature };

export interface PlanSubject {
  slug: string;
  status: TenantStatus;
  planTier: PlanTierKey;
  stripeSubscriptionId: string | null;
}

/** The Tenant fields planAllows reads, for a select that carries them along. */
export const PLAN_SUBJECT_SELECT = {
  slug: true,
  status: true,
  planTier: true,
  stripeSubscriptionId: true,
} as const;

/** Just the plan fields, from a wider Tenant read made with PLAN_SUBJECT_SELECT. */
export function planSubjectOf(tenant: PlanSubject): PlanSubject {
  return {
    slug: tenant.slug,
    status: tenant.status,
    planTier: tenant.planTier,
    stripeSubscriptionId: tenant.stripeSubscriptionId,
  };
}

const PLAN = `the ${THE_PLAN.name} plan`;

const MESSAGES: Readonly<Record<PlanFeature, string>> = {
  quickbooks: `QuickBooks comes with ${PLAN}. Choose it in Settings under Plan & Billing.`,
  bankFeed: `The bank feed comes with ${PLAN} and starts once its first payment goes through. Choose it in Settings under Plan & Billing.`,
  connector: `The Claude connector and the API come with ${PLAN}. Choose it in Settings under Plan & Billing, then connect again.`,
};

export function planFeatureMessage(feature: PlanFeature): string {
  return MESSAGES[feature];
}

/** For a settings card, so a connection the plan has paused never reads as working. */
const PAUSED: Readonly<Record<PlanFeature, string>> = {
  quickbooks: `QuickBooks comes with ${PLAN}, so nothing is sent to QuickBooks until the workspace is on it. The connection stays saved.`,
  bankFeed: `The bank feed comes with ${PLAN} and starts once its first payment goes through. Connected banks do not sync until then, and their transactions stay readable.`,
  connector: `The Claude connector and the API come with ${PLAN}. Connected apps and API keys are paused until the workspace is on it, then work again.`,
};

export function planPausedMessage(feature: PlanFeature): string {
  return PAUSED[feature];
}

export function planAllows(
  feature: PlanFeature,
  subject: PlanSubject,
  compSlugs: ReadonlySet<string> | ReadonlyMap<string, unknown> = parseCompBudgets(
    process.env.PE_AI_COMP_BUDGETS,
  ),
): boolean {
  if (!isWritable(subject.status)) return false;
  if (compSlugs.has(subject.slug)) return true;
  const subscribed = subject.stripeSubscriptionId != null;
  if (feature === "bankFeed") {
    const paid = subscribed && (subject.status === "ACTIVE" || subject.status === "PAST_DUE");
    return paid && tierIncludes(subject.planTier, feature);
  }
  if (subject.status === "FREE") return tierIncludes("FREE", feature);
  if (subject.status === "ACTIVE" && !subscribed) return true;
  return tierIncludes(subject.planTier, feature);
}

export class PlanFeatureError extends Error {
  readonly httpStatus = 402;
  readonly code = "plan_feature";
  constructor(readonly feature: PlanFeature) {
    super(planFeatureMessage(feature));
    this.name = "PlanFeatureError";
  }
}

/** Tenant is the root model, so this lookup needs no workspace scope. */
export async function loadPlanSubject(tenantId: string): Promise<PlanSubject | null> {
  return prisma.tenant.findUnique({ where: { id: tenantId }, select: PLAN_SUBJECT_SELECT });
}

export async function tenantPlanAllows(feature: PlanFeature, tenantId: string): Promise<boolean> {
  const subject = await loadPlanSubject(tenantId);
  return subject != null && planAllows(feature, subject);
}

/** For the routes that start a feature: refuse with the plan the feature needs. */
export async function assertTenantPlanAllows(feature: PlanFeature, tenantId: string): Promise<void> {
  if (!(await tenantPlanAllows(feature, tenantId))) throw new PlanFeatureError(feature);
}
