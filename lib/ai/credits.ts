/**
 * Prepaid AI credits.
 *
 * THE RULE: AI runs on money already collected. A workspace's balance lives on
 * Tenant.aiCreditMicroCents, and it only ever goes up when a payment cleared
 * (a plan invoice's included credits, a credit pack) or the owner granted it.
 * Every model call takes its worst-case cost from the balance BEFORE it runs
 * (lib/ai/call-bound.ts) and settles to the real cost after. A database CHECK
 * keeps the balance at zero or above, so no race or bug can spend money nobody
 * paid: an overdraw fails in the database, not in a bill.
 *
 * One credit is $1 of AI at list price (lib/ai/model-pricing.ts).
 *
 * Every change other than a call's own spend is written to AiCreditEntry in
 * the same transaction, keyed per workspace by where it came from, so a
 * retried Stripe event can never grant twice. The insert uses skipDuplicates
 * rather than catching a unique violation: a database error kills a Prisma
 * connection to pglite, which is what the tests run on.
 *
 * Credits bought never expire. Credits included with a paid plan expire at
 * the end of the month after the month they arrive, and every call spends
 * them first. Tenant.aiIncludedMicroCents tracks how much of the balance is
 * still included credit. Every path that changes the balance keeps it at or
 * below the truth, so an expiry can only ever take included credits.
 */
import type { PlanTierKey, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { PLAN_CATALOG } from "@/lib/billing/catalog";
import { MICRO_CENTS_PER_USD } from "./model-pricing";

/** One credit is one dollar of AI at list price. */
export const CREDIT_MICRO_CENTS = MICRO_CENTS_PER_USD;

/**
 * Credits a paid plan month includes, read from each plan's entitlement record
 * (lib/billing/catalog.ts). Free includes none, and every paid plan keeps a
 * margin with all of them spent.
 */
export const INCLUDED_CREDITS: Readonly<Record<PlanTierKey, number>> = {
  FREE: PLAN_CATALOG.FREE.includedCredits,
  SOLO: PLAN_CATALOG.SOLO.includedCredits,
  STUDIO: PLAN_CATALOG.STUDIO.includedCredits,
  PRODUCTION: PLAN_CATALOG.PRODUCTION.includedCredits,
  AGENCY: PLAN_CATALOG.AGENCY.includedCredits,
};

export type CreditEntryKind =
  | "PURCHASE"
  | "INCLUDED"
  | "OWNER_GRANT"
  | "DISPUTE_FREEZE"
  | "DISPUTE_RELEASE"
  | "REFUND"
  | "EXPIRED";

/**
 * Months turn over at noon UTC on the 1st, which is already the 1st in every
 * US time zone, Hawaii included. So a credit said to last through November 30
 * lasts through all of November 30 wherever the customer is.
 */
const MONTH_TURNS_OVER_MS = 12 * 60 * 60 * 1000;

/** When credits included with a plan expire: the end of the month after the month they arrived. */
export function includedCreditsExpireAt(arrivedAt: Date): Date {
  const shifted = new Date(arrivedAt.getTime() - MONTH_TURNS_OVER_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 2, 1) + MONTH_TURNS_OVER_MS,
  );
}

/** The last day included credits can be spent, for display: midnight UTC on that date. */
export function lastDayBeforeExpiry(expiresAt: Date): Date {
  const day = new Date(expiresAt.getTime() - MONTH_TURNS_OVER_MS - 1);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
}

/** The month an expiry runs in, "2026-12", which keys its ledger row. */
function expiryMonthKey(now: Date): string {
  const shifted = new Date(now.getTime() - MONTH_TURNS_OVER_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * A call's real cost comes off the included credits first, never below zero.
 * Rounded up, so the included part can only ever end up lower than the truth.
 */
function spendIncluded(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  tenantId: string,
  costMicroCents: number,
) {
  const cost = Math.max(0, Math.ceil(costMicroCents));
  return tx.$executeRaw`
    UPDATE "Tenant" SET "aiIncludedMicroCents" = GREATEST(0, "aiIncludedMicroCents" - ${cost})
    WHERE "id" = ${tenantId}`;
}

/**
 * The whole credits a payment can fund, after the most a card payment costs
 * to take: 5% plus 30 cents, above Stripe's US and international card rates.
 * A credit is $1 of AI, so no payment can buy more AI than it brought in.
 */
export function creditsCoveredByPayment(amountPaidCents: number): number {
  if (!Number.isFinite(amountPaidCents) || amountPaidCents <= 0) return 0;
  const cents = Math.floor(amountPaidCents);
  const net = cents - Math.ceil(cents * 0.05) - 30;
  return Math.max(0, Math.floor(net / 100));
}

/** A yearly plan's credits arrive one month at a time, 30 days apart. */
const YEARLY_MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const YEARLY_MONTHS = 12;

/** Display credits with up to two decimals. */
export function microCentsToCredits(microCents: number): number {
  return Math.floor((microCents / CREDIT_MICRO_CENTS) * 100) / 100;
}

/**
 * Add credits once per source. Returns true when this call granted them, false
 * when that source already had. Never runs without a positive amount. Only an
 * INCLUDED grant with an expiry counts as included credit; one without never
 * expires, like every grant made before expiry existed.
 */
export async function grantCredits(args: {
  tenantId: string;
  kind: Exclude<CreditEntryKind, "DISPUTE_FREEZE" | "REFUND" | "EXPIRED">;
  amountMicroCents: number;
  sourceRef: string;
  expiresAt?: Date;
}): Promise<boolean> {
  const amount = Math.trunc(args.amountMicroCents);
  if (amount <= 0) return false;
  const expiring = args.kind === "INCLUDED" && args.expiresAt !== undefined;
  return withTenant({ tenantId: args.tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const inserted = await tx.aiCreditEntry.createMany({
        data: [
          {
            tenantId: args.tenantId,
            kind: args.kind,
            amountMicroCents: amount,
            sourceRef: args.sourceRef,
            expiresAt: expiring ? args.expiresAt : null,
          },
        ],
        skipDuplicates: true,
      });
      if (inserted.count === 0) return false;
      await tx.tenant.update({
        where: { id: args.tenantId },
        data: {
          aiCreditMicroCents: { increment: amount },
          ...(expiring ? { aiIncludedMicroCents: { increment: amount } } : {}),
        },
      });
      return true;
    }),
  );
}

/**
 * Take a call's worst-case cost from the balance, all or nothing. One UPDATE
 * with the balance check in its WHERE, so two calls racing for the last
 * credits cannot both win.
 */
export async function reserveCredits(tenantId: string, amountMicroCents: number): Promise<boolean> {
  const amount = Math.max(0, Math.ceil(amountMicroCents));
  const taken = await prisma.tenant.updateMany({
    where: { id: tenantId, aiCreditMicroCents: { gte: amount } },
    data: { aiCreditMicroCents: { decrement: amount } },
  });
  return taken.count === 1;
}

/** Put credits back: an unused reservation, or the part a call did not need. */
export async function returnCredits(tenantId: string, amountMicroCents: number): Promise<void> {
  const amount = Math.trunc(amountMicroCents);
  if (amount <= 0) return;
  await prisma.tenant.update({
    where: { id: tenantId },
    data: { aiCreditMicroCents: { increment: amount } },
  });
}

/**
 * Take up to `amountMicroCents`, never below zero, and spend `costMicroCents`
 * of included credits. Returns what was taken. The row lock makes the read and
 * the write one step.
 */
async function takeUpTo(
  tenantId: string,
  amountMicroCents: number,
  costMicroCents: number,
): Promise<number> {
  const amount = Math.trunc(amountMicroCents);
  return prisma.$transaction(async (tx) => {
    await spendIncluded(tx, tenantId, costMicroCents);
    if (amount <= 0) return 0;
    const rows = await tx.$queryRaw<Array<{ balance: number }>>`
      SELECT "aiCreditMicroCents" AS balance FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
    const take = Math.min(amount, Math.max(0, Number(rows[0]?.balance ?? 0)));
    if (take > 0) {
      await tx.tenant.update({
        where: { id: tenantId },
        data: { aiCreditMicroCents: { decrement: take } },
      });
    }
    return take;
  });
}

/**
 * Settle a call against what was reserved for it. The real cost is normally
 * below the reservation and the rest goes back. A real cost above it means the
 * bound in lib/ai/call-bound.ts missed something: the extra is taken from
 * whatever balance is left and the shortfall is logged loudly, because that is
 * the one way money nobody paid can be spent.
 */
export async function settleCredits(args: {
  tenantId: string;
  reservedMicroCents: number;
  costMicroCents: number;
  modelId: string;
}): Promise<void> {
  const difference = args.reservedMicroCents - args.costMicroCents;
  if (difference >= 0) {
    const back = Math.trunc(difference);
    await prisma.$transaction(async (tx) => {
      await spendIncluded(tx, args.tenantId, args.costMicroCents);
      if (back > 0) {
        await tx.tenant.update({
          where: { id: args.tenantId },
          data: { aiCreditMicroCents: { increment: back } },
        });
      }
    });
    return;
  }
  const overrun = -difference;
  const taken = await takeUpTo(args.tenantId, overrun, args.costMicroCents);
  if (taken < overrun) {
    logError(
      { route: "lib/ai/credits.settleCredits (CREDIT OVERRUN)", tenantId: args.tenantId },
      new Error(
        `${args.modelId} cost ${args.costMicroCents} micro-cents against a reservation of ` +
          `${args.reservedMicroCents}; ${overrun - taken} micro-cents went unpaid.`,
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Credit packs
// ---------------------------------------------------------------------------

/** The ledger key of a pack's grant. A Checkout payment has one PaymentIntent. */
export function packSourceRef(paymentIntentId: string): string {
  return `pack:${paymentIntentId}`;
}

/**
 * Grant a paid credit pack. Keyed by the payment, so the completed and the
 * delayed-payment events for one Checkout session grant once between them.
 * The credits are the pack's share of what was paid against its price, so a
 * discounted payment buys a discounted pack, and never more than the payment
 * covers after card fees.
 */
export async function grantPackCredits(args: {
  tenantId: string;
  paymentIntentId: string;
  packCredits: number;
  packPriceCents: number;
  amountPaidCents: number;
}): Promise<number> {
  const paid = Number.isFinite(args.amountPaidCents) ? Math.floor(args.amountPaidCents) : 0;
  const share =
    args.packPriceCents > 0 && paid > 0
      ? Math.floor((args.packCredits * Math.min(paid, args.packPriceCents)) / args.packPriceCents)
      : 0;
  const credits = Math.min(share, creditsCoveredByPayment(paid));
  if (credits <= 0) return 0;
  const amount = credits * CREDIT_MICRO_CENTS;
  const granted = await grantCredits({
    tenantId: args.tenantId,
    kind: "PURCHASE",
    amountMicroCents: amount,
    sourceRef: packSourceRef(args.paymentIntentId),
  });
  return granted ? amount : 0;
}

/**
 * Whether this workspace was granted the credit pack a payment bought. A
 * refund or dispute finds its workspace by Stripe customer; when that
 * customer has since changed, the webhook falls back to the workspace named
 * in the payment's metadata and confirms it here, inside that workspace's own
 * scope, before taking anything back.
 */
export async function workspaceHoldsPackPayment(
  tenantId: string,
  paymentIntentId: string,
): Promise<boolean> {
  const entry = await withTenant({ tenantId }, () =>
    prisma.aiCreditEntry.findFirst({
      where: { kind: "PURCHASE", sourceRef: packSourceRef(paymentIntentId) },
      select: { id: true },
    }),
  );
  return entry !== null;
}

// ---------------------------------------------------------------------------
// Included credits from a paid plan invoice
// ---------------------------------------------------------------------------

/** The plan line of an invoice: its price and the period it pays for. */
export interface InvoicePlanLine {
  priceId: string;
  periodStartSeconds: number;
  periodEndSeconds: number;
}

/** Monthly or yearly, read from the period the line pays for. */
export function isYearlyPeriod(line: InvoicePlanLine): boolean {
  return line.periodEndSeconds - line.periodStartSeconds > 40 * 24 * 60 * 60;
}

/**
 * Grant a paid plan invoice's included credits. Only a subscription's own
 * first or renewal charge counts, and only when money actually moved: a $0
 * invoice (a trial starting, a fully discounted month) grants nothing. A
 * mid-month upgrade's proration grants nothing either; the new plan's credits
 * arrive with its first full month. A yearly invoice grants its first month
 * now and the rest one month at a time (ensureYearlyCreditsCurrent).
 *
 * A discounted invoice grants no more than it paid for: the credits are the
 * plan's, capped at what the payment covers (creditsCoveredByPayment), spread
 * over twelve months for a yearly plan.
 */
export async function grantIncludedCredits(args: {
  tenantId: string;
  invoiceId: string;
  billingReason: string | undefined;
  amountPaidCents: number;
  planTier: PlanTierKey;
  line: InvoicePlanLine;
  now?: Date;
}): Promise<number> {
  if (args.billingReason !== "subscription_create" && args.billingReason !== "subscription_cycle") {
    return 0;
  }
  if (!(args.amountPaidCents > 0)) return 0;
  const months = isYearlyPeriod(args.line) ? YEARLY_MONTHS : 1;
  const credits = Math.min(
    INCLUDED_CREDITS[args.planTier],
    Math.floor(creditsCoveredByPayment(args.amountPaidCents) / months),
  );
  if (credits <= 0) return 0;
  const amount = credits * CREDIT_MICRO_CENTS;
  const sourceRef = months > 1
    ? `invoice:${args.invoiceId}:month:1`
    : `invoice:${args.invoiceId}`;
  const granted = await grantCredits({
    tenantId: args.tenantId,
    kind: "INCLUDED",
    amountMicroCents: amount,
    sourceRef,
    expiresAt: includedCreditsExpireAt(args.now ?? new Date()),
  });
  return granted ? amount : 0;
}

/**
 * Grant a yearly plan's monthly credits that have come due. Runs before a
 * workspace's AI call, so no scheduler is needed. The anchor is the newest
 * yearly first-month grant; a newer plan payment after it (the customer moved
 * to monthly or bought a new year) ends that year's schedule. Stops while the
 * workspace is not ACTIVE on a subscription, so a canceled or refunded year
 * stops paying out. Each month expires as if paid on its due date, and a month
 * that would already have expired is not paid out late. A year whose first
 * month was granted before expiry existed keeps paying out credits that never
 * expire. Returns the micro-cents granted by this call.
 */
export async function ensureYearlyCreditsCurrent(
  tenant: { id: string; status: string; stripeSubscriptionId: string | null },
  now: Date = new Date(),
): Promise<number> {
  if (tenant.status !== "ACTIVE" || !tenant.stripeSubscriptionId) return 0;
  return withTenant({ tenantId: tenant.id }, async () => {
    const anchor = await prisma.aiCreditEntry.findFirst({
      where: { kind: "INCLUDED", sourceRef: { endsWith: ":month:1" } },
      orderBy: { createdAt: "desc" },
    });
    if (!anchor) return 0;
    // Money taken back ends the year's payouts: a refund after the year was
    // paid, or a dispute that is open or was lost. A credit pack's refund is
    // about that pack only and leaves the plan alone.
    const refunded = await prisma.aiCreditEntry.findFirst({
      where: {
        kind: "REFUND",
        createdAt: { gt: anchor.createdAt },
        sourceRef: { startsWith: "refund:" },
      },
      select: { id: true },
    });
    if (refunded || (await disputeHoldsAi(tenant.id))) return 0;
    const prefix = anchor.sourceRef.slice(0, -":month:1".length);
    const superseded = await prisma.aiCreditEntry.findFirst({
      where: {
        kind: "INCLUDED",
        createdAt: { gt: anchor.createdAt },
        NOT: { sourceRef: { startsWith: `${prefix}:month:` } },
      },
      select: { id: true },
    });
    if (superseded) return 0;
    const due = Math.min(
      YEARLY_MONTHS,
      Math.floor((now.getTime() - anchor.createdAt.getTime()) / YEARLY_MONTH_MS) + 1,
    );
    let granted = 0;
    for (let month = 2; month <= due; month += 1) {
      const dueAt = new Date(anchor.createdAt.getTime() + (month - 1) * YEARLY_MONTH_MS);
      const expiresAt = anchor.expiresAt ? includedCreditsExpireAt(dueAt) : undefined;
      if (expiresAt && expiresAt <= now) continue;
      const fresh = await grantCredits({
        tenantId: tenant.id,
        kind: "INCLUDED",
        amountMicroCents: anchor.amountMicroCents,
        sourceRef: `${prefix}:month:${month}`,
        expiresAt,
      });
      if (fresh) granted += anchor.amountMicroCents;
    }
    return granted;
  });
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

/**
 * A customer disputed a payment: freeze every credit the workspace has not
 * spent, because AI already spent from that payment cannot be taken back and
 * nothing more should run on money that may be returned. Once per dispute.
 */
export async function freezeCreditsForDispute(tenantId: string, disputeId: string): Promise<number> {
  return withTenant({ tenantId }, async () => {
    const sourceRef = `dispute:${disputeId}:freeze`;
    const already = await prisma.aiCreditEntry.findFirst({
      where: { sourceRef },
      select: { id: true },
    });
    if (already) return 0;
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ balance: number }>>`
        SELECT "aiCreditMicroCents" AS balance FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
      const take = Math.max(0, Number(rows[0]?.balance ?? 0));
      const inserted = await tx.aiCreditEntry.createMany({
        data: [{ tenantId, kind: "DISPUTE_FREEZE", amountMicroCents: -take, sourceRef }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) return 0;
      // Whatever comes back, on a win or a later purchase, never expires.
      await tx.tenant.update({
        where: { id: tenantId },
        data: { aiCreditMicroCents: { decrement: take }, aiIncludedMicroCents: 0 },
      });
      return take;
    });
  });
}

/**
 * The dispute was won: give back exactly what its freeze took. The release is
 * recorded even when the freeze took nothing, because the release is also what
 * lets the workspace's AI run again (disputeHoldsAi).
 */
export async function releaseDisputeFreeze(tenantId: string, disputeId: string): Promise<number> {
  return withTenant({ tenantId }, async () => {
    const freeze = await prisma.aiCreditEntry.findFirst({
      where: { sourceRef: `dispute:${disputeId}:freeze` },
      select: { amountMicroCents: true },
    });
    if (!freeze) return 0;
    const amount = Math.max(0, -freeze.amountMicroCents);
    if (amount > 0) {
      const granted = await grantCredits({
        tenantId,
        kind: "DISPUTE_RELEASE",
        amountMicroCents: amount,
        sourceRef: `dispute:${disputeId}:release`,
      });
      return granted ? amount : 0;
    }
    await prisma.aiCreditEntry.createMany({
      data: [
        { tenantId, kind: "DISPUTE_RELEASE", amountMicroCents: 0, sourceRef: `dispute:${disputeId}:release` },
      ],
      skipDuplicates: true,
    });
    return 0;
  });
}

/**
 * Whether a dispute stops this workspace's AI: one is open, or one was lost.
 * While a payment is disputed nothing more runs on it, which also covers the
 * part of an in-flight call's reservation that comes back after the freeze. A
 * lost dispute keeps AI off until the owner clears it by recording a
 * DISPUTE_RELEASE entry for that dispute, because the money it paid for AI
 * went back to the customer.
 */
export async function disputeHoldsAi(tenantId: string): Promise<boolean> {
  return withTenant({ tenantId }, async () => {
    const entries = await prisma.aiCreditEntry.findMany({
      where: { kind: { in: ["DISPUTE_FREEZE", "DISPUTE_RELEASE"] } },
      select: { kind: true, sourceRef: true },
    });
    const released = new Set(
      entries.filter((e) => e.kind === "DISPUTE_RELEASE").map((e) => disputeIdOf(e.sourceRef)),
    );
    return entries.some(
      (e) => e.kind === "DISPUTE_FREEZE" && !released.has(disputeIdOf(e.sourceRef)),
    );
  });
}

function disputeIdOf(sourceRef: string): string {
  return sourceRef.split(":")[1] ?? sourceRef;
}

// ---------------------------------------------------------------------------
// Refunds
// ---------------------------------------------------------------------------

/**
 * A payment was refunded: take back unspent credits worth the newly refunded
 * amount, never below zero. Stripe reports a charge's refunds as a running
 * total, so each step is recorded under that total and only the increase since
 * the last one is taken back. A retried event finds its step already recorded.
 * The step is recorded even when nothing was left to take, because a refund
 * also ends a yearly plan's remaining monthly credits.
 *
 * A credit pack's refund takes back that pack's credits in proportion to the
 * part refunded, not a dollar of credit per dollar refunded, so refunding a
 * pack never reaches into credits a plan payment bought. It is recorded under
 * its own prefix so it does not end a yearly plan's payouts either.
 */
export async function takeBackRefundedCredits(
  tenantId: string,
  chargeId: string,
  refundedTotalCents: number,
  charge: { paymentIntentId?: string; amountCents?: number } = {},
): Promise<number> {
  const total = Math.floor(refundedTotalCents);
  if (!(total > 0)) return 0;
  return withTenant({ tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ balance: number; included: number }>>`
        SELECT "aiCreditMicroCents" AS balance, "aiIncludedMicroCents" AS included
        FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
      const pack = charge.paymentIntentId
        ? await tx.aiCreditEntry.findFirst({
            where: { sourceRef: packSourceRef(charge.paymentIntentId) },
            select: { amountMicroCents: true },
          })
        : null;
      const chargeCents = Math.floor(charge.amountCents ?? 0);
      const byPack = pack !== null && chargeCents > 0;
      const prefix = byPack ? `pack-refund:${chargeId}:` : `refund:${chargeId}:`;
      const earlier = await tx.aiCreditEntry.findMany({
        where: { sourceRef: { startsWith: prefix } },
        select: { sourceRef: true },
      });
      const already = earlier.reduce(
        (max, e) => Math.max(max, Number(e.sourceRef.slice(prefix.length)) || 0),
        0,
      );
      if (total <= already) return 0;
      const owed = byPack
        ? (pack.amountMicroCents * (Math.min(total, chargeCents) - Math.min(already, chargeCents))) /
          chargeCents
        : ((total - already) * CREDIT_MICRO_CENTS) / 100;
      const balance = Math.max(0, Number(rows[0]?.balance ?? 0));
      const take = Math.min(Math.ceil(owed), balance);
      const inserted = await tx.aiCreditEntry.createMany({
        data: [{ tenantId, kind: "REFUND", amountMicroCents: -take, sourceRef: `${prefix}${total}` }],
        skipDuplicates: true,
      });
      if (inserted.count === 0 || take === 0) return 0;
      // A plan refund takes back the plan's own included credits. Either kind
      // leaves no more included credit than the balance holds.
      const included = Math.max(0, Number(rows[0]?.included ?? 0)) - (byPack ? 0 : take);
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          aiCreditMicroCents: { decrement: take },
          aiIncludedMicroCents: Math.max(0, Math.min(included, balance - take)),
        },
      });
      return take;
    }),
  );
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/**
 * Expire included credits whose month has passed. Calls spend included credits
 * first and the oldest are used up first, so what is left of them is the
 * newest grants: anything in Tenant.aiIncludedMicroCents beyond the grants
 * still inside their window has expired. Never takes more than the balance
 * holds, so a call's reservation in flight caps it, and what that leaves
 * expires at the next month's turn. Once per month, under the row lock.
 */
export async function expireIncludedCredits(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant({ tenantId }, async () => {
    // Most workspaces hold no plan credits; skip the row lock for them.
    const quick = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { aiIncludedMicroCents: true },
    });
    if (!quick || quick.aiIncludedMicroCents <= 0) return 0;
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ balance: number; included: number }>>`
        SELECT "aiCreditMicroCents" AS balance, "aiIncludedMicroCents" AS included
        FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
      const included = Math.max(0, Number(rows[0]?.included ?? 0));
      if (included === 0) return 0;
      const live = await tx.aiCreditEntry.aggregate({
        where: { kind: "INCLUDED", expiresAt: { gt: now } },
        _sum: { amountMicroCents: true },
      });
      const overdue = included - (live._sum.amountMicroCents ?? 0);
      const take = Math.min(overdue, Math.max(0, Number(rows[0]?.balance ?? 0)));
      if (take <= 0) return 0;
      const inserted = await tx.aiCreditEntry.createMany({
        data: [{ tenantId, kind: "EXPIRED", amountMicroCents: -take, sourceRef: `expire:${expiryMonthKey(now)}` }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) return 0;
      await tx.tenant.update({
        where: { id: tenantId },
        data: { aiCreditMicroCents: { decrement: take }, aiIncludedMicroCents: { decrement: take } },
      });
      return take;
    });
  });
}

/**
 * The included credits that expire soonest, for display: how many and when.
 * The unspent included credits are the newest grants, so walk back from the
 * newest until they are all accounted for. Null when none can expire.
 */
export async function soonestIncludedExpiry(
  tenantId: string,
  includedMicroCents: number,
  now: Date = new Date(),
): Promise<{ microCents: number; expiresAt: Date } | null> {
  let left = Math.max(0, includedMicroCents);
  if (left === 0) return null;
  const grants = await withTenant({ tenantId }, () =>
    prisma.aiCreditEntry.findMany({
      where: { kind: "INCLUDED", expiresAt: { gt: now } },
      orderBy: [{ expiresAt: "desc" }, { createdAt: "desc" }],
      select: { amountMicroCents: true, expiresAt: true },
    }),
  );
  let soonest: { microCents: number; expiresAt: Date } | null = null;
  for (const grant of grants) {
    if (left === 0 || !grant.expiresAt) break;
    const part = Math.min(grant.amountMicroCents, left);
    left -= part;
    soonest =
      soonest && soonest.expiresAt.getTime() === grant.expiresAt.getTime()
        ? { microCents: soonest.microCents + part, expiresAt: grant.expiresAt }
        : { microCents: part, expiresAt: grant.expiresAt };
  }
  return soonest;
}
