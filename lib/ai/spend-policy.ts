/**
 * The AI spend policy, pure decision logic, no database, no env reads at
 * import time. lib/ai/spend-guard.ts supplies the counters; this file decides.
 *
 * THE RULE
 * Every model call bills the owner's AI Gateway, so a call runs only when
 * something pays for it, and only out of money already collected:
 *
 *   1. COMP: a workspace the owner named in PE_AI_COMP_BUDGETS (slug=usd) runs
 *      AI inside that budget first. No entry means $0, so a workspace the
 *      owner never named gets no free AI at all.
 *   2. CREDITS: otherwise a writable workspace spends its prepaid credit
 *      balance (lib/ai/credits.ts), which only grows when a payment clears: a
 *      paid plan invoice's included credits, or a credit pack. Free trials,
 *      granted founders and past-due workspaces have none until they pay.
 *      Each call takes its worst case from the balance before it runs, so the
 *      balance, not this file, is what stops an overdraw.
 *   3. PLATFORM: with no workspace, AI runs only inside an explicit platform
 *      operator scope (lib/platform-ai-scope.ts) and inside
 *      PE_PLATFORM_AI_USD_CAP, whose default is also $0.
 *
 * Everything else is refused: a call with no workspace and no operator scope,
 * and any workspace that is not writable (SUSPENDED, CANCELED), which is the
 * pre-existing rule in lib/billing/enforcement.ts ("SUSPENDED and CANCELED
 * block writes, AI generation, and external sends").
 *
 * Budgets are measured over a rolling 30 days in ledger dollars, which is what
 * lib/ai/model-pricing.ts charges for a call. Rows written before this rule
 * carry the retired TRIAL and PAID buckets.
 */
import type { TenantStatus } from "@prisma/client";
import { usdToMicroCents } from "./model-pricing";

/** Which budget a call is drawn against. Mirrors AiSpendLedger.bucket. */
export type SpendBucket = "CREDITS" | "COMP" | "PLATFORM" | "ANONYMOUS";

/** Comp and platform budgets are measured over this rolling window. */
export const SPEND_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function nonNegativeUsd(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  // A malformed or negative value must never become a budget.
  if (!Number.isFinite(value) || value < 0) return null;
  return usdToMicroCents(value);
}

/**
 * Parse PE_AI_COMP_BUDGETS: `slug=usd` pairs, comma separated, for example
 * `pe-demo=50,claude-review=10`. A malformed pair is skipped rather than
 * guessed at, and a slug named twice keeps the smaller budget, so every
 * mistake in the value fails toward $0.
 */
export function parseCompBudgets(raw: string | undefined): ReadonlyMap<string, number> {
  const budgets = new Map<string, number>();
  for (const pair of (raw ?? "").split(",")) {
    const [slug, usd, extra] = pair.split("=").map((part) => part.trim());
    if (!slug || usd === undefined || extra !== undefined) continue;
    const microCents = nonNegativeUsd(usd);
    if (microCents === null) continue;
    const previous = budgets.get(slug);
    budgets.set(slug, previous === undefined ? microCents : Math.min(previous, microCents));
  }
  return budgets;
}

/** PE_PLATFORM_AI_USD_CAP in micro-cents. Unset or malformed is $0. */
export function resolvePlatformBudget(env: Record<string, string | undefined>): number {
  return nonNegativeUsd(env.PE_PLATFORM_AI_USD_CAP) ?? 0;
}

/** The workspace fields the bucket depends on. */
export interface SpendTenant {
  status: TenantStatus;
  /** Tenant.stripeSubscriptionId is set. */
  hasSubscription: boolean;
  /** Tenant.subscriptionTrialEnd: set while the Stripe subscription is trialing. */
  subscriptionTrialEnd?: Date | null;
}

/**
 * True when the current period is paid: an ACTIVE subscription past any trial
 * it carried over. Only chooses the words of a refusal; what a workspace may
 * spend is its credit balance. PAST_DUE is not paid: the subscription exists
 * but its last invoice failed.
 */
export function isPaidPeriod(tenant: SpendTenant, now: Date): boolean {
  return (
    tenant.status === "ACTIVE" &&
    tenant.hasSubscription &&
    !isSubscriptionTrial(tenant, now)
  );
}

function isSubscriptionTrial(tenant: SpendTenant, now: Date): boolean {
  return (
    tenant.status === "ACTIVE" &&
    !!tenant.subscriptionTrialEnd &&
    tenant.subscriptionTrialEnd.getTime() > now.getTime()
  );
}

export type SpendDecision =
  | { allowed: true; bucket: SpendBucket }
  | { allowed: false; bucket: SpendBucket; reason: SpendDenialReason; message: string };

export type SpendDenialReason =
  | "workspace_not_writable"
  | "no_credits"
  | "insufficient_credits"
  | "comp_budget_spent"
  | "no_workspace"
  | "platform_budget_spent"
  | "payment_disputed"
  | "counters_unavailable";

/**
 * The gate for a workspace. Called before a model call runs.
 *
 * A comp budget is checked against what was spent before the call, so a
 * workspace just under its budget can overshoot by one call. Credits have no
 * such slack: the call's worst case is taken from the balance first
 * (lib/ai/spend-guard.ts), and a balance that cannot cover it is refused there.
 */
export function decideSpend(args: SpendTenant & {
  writable: boolean;
  /** This workspace's comp budget for the window, in micro-cents. 0 = none. */
  compBudgetMicroCents: number;
  /** Micro-cents this workspace has spent inside the window. */
  compSpentMicroCents: number;
  /** Tenant.aiCreditMicroCents: the prepaid balance. */
  creditMicroCents: number;
  /** Defaults to the current time. */
  now?: Date;
}): SpendDecision {
  const now = args.now ?? new Date();
  const compRemaining =
    args.compBudgetMicroCents > 0 && args.compSpentMicroCents < args.compBudgetMicroCents;
  const bucket: SpendBucket = compRemaining ? "COMP" : "CREDITS";

  if (!args.writable) {
    return {
      allowed: false,
      bucket,
      reason: "workspace_not_writable",
      message:
        `This workspace is ${args.status.toLowerCase()} and read-only. ` +
        `Everything you built stays viewable; resolve billing to restore AI generation.`,
    };
  }
  if (compRemaining) return { allowed: true, bucket: "COMP" };
  if (args.creditMicroCents > 0) return { allowed: true, bucket: "CREDITS" };
  if (args.compBudgetMicroCents > 0) {
    return {
      allowed: false,
      bucket,
      reason: "comp_budget_spent",
      message:
        "This workspace has used its AI allowance for the last 30 days. " +
        "Everything else keeps working.",
    };
  }
  return { allowed: false, bucket, reason: "no_credits", message: noCreditsMessage(args, now) };
}

function noCreditsMessage(tenant: SpendTenant, now: Date): string {
  if (tenant.status === "PAST_DUE") {
    return (
      "The last payment for this workspace did not go through, so it has no AI " +
      "credits until it does. Everything else keeps working. Update the payment " +
      "method under Settings to turn AI back on, or buy a credit pack in " +
      "Plan & Billing."
    );
  }
  // A trial carried into a plan already has its subscription, so telling it to
  // choose one would be wrong. Credits arrive when that plan first bills.
  if (isSubscriptionTrial(tenant, now)) {
    return (
      "AI credits arrive when your plan's free period ends and its first " +
      "payment clears, or buy a credit pack in Plan & Billing to start now. " +
      "Everything else keeps working."
    );
  }
  if (isPaidPeriod(tenant, now)) {
    return (
      "This workspace has used its AI credits. Buy a credit pack in Plan & " +
      "Billing, or your next plan payment adds more. Everything else keeps working."
    );
  }
  if (tenant.status === "FREE") {
    return (
      "The Free plan includes no AI. Buy a credit pack in Plan & Billing, or " +
      "choose a plan, which includes credits every month. Everything else on " +
      "Free keeps working."
    );
  }
  if (tenant.status === "TRIALING") {
    return (
      "AI generation runs on prepaid credits. Buy a credit pack in Plan & " +
      "Billing, or choose a plan, which includes credits every month. The " +
      "free trial covers everything else in the workspace."
    );
  }
  return (
    "AI generation runs on prepaid credits, and this workspace has none. " +
    "Buy a credit pack in Plan & Billing, or choose a plan, which includes " +
    "credits every month. Everything else keeps working."
  );
}

/** The gate for a call made outside any workspace. */
export function decideNoWorkspaceSpend(args: {
  /** The call runs inside lib/platform-ai-scope.ts. */
  platformScope: boolean;
  budgetMicroCents: number;
  spentMicroCents: number;
}): SpendDecision {
  if (!args.platformScope) {
    return {
      allowed: false,
      bucket: "ANONYMOUS",
      reason: "no_workspace",
      message: "AI generation runs inside a Production Engine workspace with AI credits.",
    };
  }
  if (args.spentMicroCents >= args.budgetMicroCents) {
    return {
      allowed: false,
      bucket: "PLATFORM",
      reason: "platform_budget_spent",
      message:
        "The platform AI budget for work outside a workspace is spent for the " +
        "last 30 days (PE_PLATFORM_AI_USD_CAP).",
    };
  }
  return { allowed: true, bucket: "PLATFORM" };
}

/** Thrown at the model-call boundary when a call is refused. */
export class AiSpendLimitError extends Error {
  readonly httpStatus = 402;
  readonly reason: SpendDenialReason;
  readonly bucket: SpendBucket;

  constructor(decision: Extract<SpendDecision, { allowed: false }>) {
    super(decision.message);
    this.name = "AiSpendLimitError";
    this.reason = decision.reason;
    this.bucket = decision.bucket;
  }
}
