/**
 * What Plan & Billing shows about AI credits: the balance, what the plan adds
 * each month, the packs for sale, and the recent ledger. Read-only.
 *
 * Ledger labels are typed against the entry kinds, so a new kind cannot reach
 * the screen as a raw code.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import {
  INCLUDED_CREDITS,
  disputeHoldsAi,
  expireIncludedCredits,
  lastDayBeforeExpiry,
  microCentsToCredits,
  soonestIncludedExpiry,
  type CreditEntryKind,
} from "@/lib/ai/credits";
import { logError } from "@/lib/logger";
import { MICRO_CENTS_PER_USD } from "@/lib/ai/model-pricing";
import { parseCompBudgets } from "@/lib/ai/spend-policy";
import {
  CREDIT_PACKS,
  CREDIT_PACK_TERMS,
  READ_ONLY_PACK_MESSAGE,
  canBuyCreditPacks,
  type CreditPack,
} from "./credit-packs";

export const CREDIT_ENTRY_LABELS: Readonly<Record<CreditEntryKind, string>> = {
  PURCHASE: "Credit pack",
  INCLUDED: "Included with your plan",
  OWNER_GRANT: "Added by Production Engine",
  DISPUTE_FREEZE: "Held during a payment dispute",
  DISPUTE_RELEASE: "Returned after a payment dispute",
  REFUND: "Taken back after a refund",
  EXPIRED: "Plan credits expired",
};

function labelFor(kind: string): string {
  return (CREDIT_ENTRY_LABELS as Record<string, string>)[kind] ?? "Credit adjustment";
}

/** Signed credits with up to two decimals, rounded toward zero. */
function signedCredits(microCents: number): number {
  const credits = microCentsToCredits(Math.abs(microCents));
  return microCents < 0 ? -credits : credits;
}

export interface CreditLedgerRow {
  id: string;
  label: string;
  /** Positive for credits added, negative for credits taken. */
  credits: number;
  /** ISO timestamp. */
  createdAt: string;
}

export interface CreditSummary {
  /** Spendable credits right now. One credit is $1 of AI. */
  balanceCredits: number;
  /** Credits a paid plan month adds, or null when the workspace is not on a subscription. */
  includedCreditsPerMonth: number | null;
  /** The plan credits that expire soonest and the last day they can be spent (ISO date), or null. */
  soonestExpiry: { credits: number; lastDay: string } | null;
  /** AI Production Engine covers for this workspace every 30 days, in dollars, or null. */
  compBudgetUsd: number | null;
  /** An open or lost payment dispute has stopped this workspace's AI. */
  pausedByDispute: boolean;
  packs: readonly CreditPack[];
  packTerms: string;
  /** Whether this workspace's status allows buying. The route also checks the OWNER role. */
  canBuy: boolean;
  cannotBuyReason: string | null;
  /** Newest first, at most RECENT_LIMIT rows. */
  recent: CreditLedgerRow[];
}

export const RECENT_LIMIT = 10;

export async function getCreditSummary(
  tenantId: string,
  now: Date = new Date(),
): Promise<CreditSummary | null> {
  // Expire what is due first, so the card never shows credits nobody can
  // spend. A failure only leaves them showing a little longer.
  await expireIncludedCredits(tenantId, now).catch((error: unknown) => {
    logError({ route: "lib/billing/credit-summary (EXPIRY)", tenantId }, error);
  });
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      slug: true,
      status: true,
      planTier: true,
      stripeSubscriptionId: true,
      aiCreditMicroCents: true,
      aiIncludedMicroCents: true,
    },
  });
  if (!tenant) return null;

  const [entries, pausedByDispute, soonest] = await Promise.all([
    withTenant({ tenantId }, () =>
      prisma.aiCreditEntry.findMany({
        orderBy: { createdAt: "desc" },
        take: RECENT_LIMIT,
        select: { id: true, kind: true, amountMicroCents: true, createdAt: true },
      }),
    ),
    disputeHoldsAi(tenantId),
    soonestIncludedExpiry(
      tenantId,
      Math.min(tenant.aiIncludedMicroCents, Math.max(0, tenant.aiCreditMicroCents)),
      now,
    ),
  ]);

  const onSubscription =
    Boolean(tenant.stripeSubscriptionId) &&
    (tenant.status === "ACTIVE" || tenant.status === "PAST_DUE");
  const compMicroCents = parseCompBudgets(process.env.PE_AI_COMP_BUDGETS).get(tenant.slug) ?? 0;
  const canBuy = canBuyCreditPacks(tenant.status);

  return {
    balanceCredits: microCentsToCredits(Math.max(0, tenant.aiCreditMicroCents)),
    includedCreditsPerMonth:
      onSubscription && tenant.planTier ? INCLUDED_CREDITS[tenant.planTier] : null,
    soonestExpiry: soonest
      ? {
          credits: microCentsToCredits(soonest.microCents),
          lastDay: lastDayBeforeExpiry(soonest.expiresAt).toISOString().slice(0, 10),
        }
      : null,
    compBudgetUsd: compMicroCents > 0 ? compMicroCents / MICRO_CENTS_PER_USD : null,
    pausedByDispute,
    packs: CREDIT_PACKS,
    packTerms: CREDIT_PACK_TERMS,
    canBuy,
    cannotBuyReason: canBuy ? null : READ_ONLY_PACK_MESSAGE,
    recent: entries.map((entry) => ({
      id: entry.id,
      label: labelFor(entry.kind),
      credits: signedCredits(entry.amountMicroCents),
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}
