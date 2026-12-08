/**
 * Connect events: a client's card cleared, or Stripe changed an account.
 *
 * Separate from lib/billing/stripe-webhook.ts because they are different
 * money. That file is the subscription this product charges a workspace; this
 * one is a client paying that workspace. They arrive on different Stripe
 * endpoints with different signing secrets, and merging them would put one
 * switch statement in charge of both directions.
 *
 * ── The tenancy rule, which is the whole security model here ──
 *
 * A Connect event names the connected account, and metadata this product wrote
 * at session creation. The account id is trusted (Stripe signed the delivery
 * and Stripe controls `event.account`); the METADATA IS NOT. A workspace owns
 * its Stripe account and can create sessions on it directly through the Stripe
 * API, carrying any metadata it likes, including another workspace's invoice
 * id.
 *
 * So the tenant is resolved from the account id, and the invoice is then read
 * INSIDE that tenant's scope. The scoping extension refuses a foreign invoice
 * by construction: a forged `productionEngineInvoiceId` resolves to nothing
 * and the event is dropped. Nothing downstream has to remember to check.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { resolveStripeConnectAccount } from "../public-tokens";
import { requireTenant, withTenant } from "../tenant-context";
import {
  ClientInvoicePaymentError,
  recordClientInvoicePayment,
  summarizeInvoicePayments,
} from "../client-invoice-payment";
import { readStripeAccountFacts } from "./connect-status";
import { logWarn } from "../logger";

export interface ConnectEventLike {
  id: string;
  type: string;
  /** The connected account. Absent on platform events, which are not ours. */
  account?: string;
  created?: number;
  data: { object: Record<string, unknown> };
}

export interface ConnectProcessResult {
  received: true;
  duplicate: boolean;
  handled: boolean;
  reason?: string;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function metadataOf(obj: Record<string, unknown>): Record<string, unknown> {
  const meta = obj.metadata;
  return meta && typeof meta === "object" && !Array.isArray(meta)
    ? (meta as Record<string, unknown>)
    : {};
}

/**
 * Process one Connect event, exactly once.
 *
 * Reuses the StripeEvent table for dedupe. Stripe event ids are unique across
 * the whole account including Connect deliveries, so the platform webhook and
 * this one cannot collide on a primary key, and a Stripe retry of an event
 * already applied is answered without touching the ledger a second time.
 */
export async function processConnectEvent(
  event: ConnectEventLike,
): Promise<ConnectProcessResult> {
  const inserted = await prisma.stripeEvent.createMany({
    data: [
      {
        id: event.id,
        type: event.type,
        payload: event as unknown as Prisma.InputJsonValue,
      },
    ],
    skipDuplicates: true,
  });
  if (inserted.count === 0) {
    const existing = await prisma.stripeEvent.findUnique({ where: { id: event.id } });
    if (existing?.processedAt) {
      return { received: true, duplicate: true, handled: false };
    }
  }

  const outcome = await applyConnectEvent(event);

  await prisma.stripeEvent.update({
    where: { id: event.id },
    data: { processedAt: new Date() },
  });

  return { received: true, duplicate: false, ...outcome };
}

async function applyConnectEvent(
  event: ConnectEventLike,
): Promise<{ handled: boolean; reason?: string }> {
  const accountId = event.account;
  if (!accountId) {
    return { handled: false, reason: "no_connected_account" };
  }

  const resolved = await resolveStripeConnectAccount(accountId);
  if (!resolved) {
    // A workspace that disconnected still has a live Stripe account, and
    // Stripe keeps delivering for a while. Not an error, and retrying will
    // not make the row exist.
    return { handled: false, reason: "unknown_account" };
  }

  switch (event.type) {
    case "account.updated":
      return withTenant({ tenantId: resolved.tenantId }, () =>
        applyAccountUpdated(resolved.paymentAccountId, event.data.object),
      );

    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return withTenant({ tenantId: resolved.tenantId }, () =>
        applyCheckoutCompleted(event),
      );

    default:
      return { handled: false, reason: "unhandled_type" };
  }
}

/** Mirror Stripe's own view of the account onto the row the product gates on. */
async function applyAccountUpdated(
  paymentAccountId: string,
  account: Record<string, unknown>,
): Promise<{ handled: boolean }> {
  const facts = readStripeAccountFacts(
    account as Parameters<typeof readStripeAccountFacts>[0],
  );
  await prisma.tenantPaymentAccount.update({
    where: { id: paymentAccountId },
    data: { ...facts, statusSyncedAt: new Date() },
  });
  return { handled: true };
}

/**
 * File a cleared card payment against its invoice.
 *
 * Goes through `recordClientInvoicePayment`, the same function the producer's
 * manual entry uses, so a card payment gets the identical overpayment guard,
 * status transition, revenue-ledger sync and reversal story. The idempotency
 * key is the Checkout Session id: Stripe can deliver both
 * `checkout.session.completed` and `async_payment_succeeded` for one session,
 * and both must land as one receipt.
 */
async function applyCheckoutCompleted(
  event: ConnectEventLike,
): Promise<{ handled: boolean; reason?: string }> {
  const session = event.data.object;

  // A completed session is not necessarily a paid one. Card is immediate;
  // delayed methods complete the session first and pay later, and filing the
  // money now would book revenue that has not arrived.
  if (str(session.payment_status) !== "paid") {
    return { handled: false, reason: "not_paid" };
  }

  const metadata = metadataOf(session);
  const invoiceId = str(metadata.productionEngineInvoiceId);
  if (!invoiceId) return { handled: false, reason: "no_invoice_metadata" };

  const amountCents = typeof session.amount_total === "number" ? session.amount_total : 0;
  if (amountCents <= 0) return { handled: false, reason: "no_amount" };

  // Tenant-scoped read: this is what makes forged metadata inert. An invoice
  // id belonging to another workspace simply does not resolve.
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    select: { id: true, projectId: true, isDeposit: true, totalCents: true },
  });
  if (!invoice) return { handled: false, reason: "invoice_not_in_tenant" };

  const sessionId = str(session.id) ?? event.id;
  const paymentIntentId = str(session.payment_intent);
  const receivedAt = event.created ? new Date(event.created * 1000) : new Date();

  try {
    await recordClientInvoicePayment({
      invoiceId: invoice.id,
      amountCents,
      receivedAt,
      method: "CARD",
      reference: paymentIntentId ?? sessionId,
      note: "Paid online by card through the invoice link.",
      idempotencyKey: `stripe_checkout_${sessionId}`,
    });
  } catch (error) {
    if (error instanceof ClientInvoicePaymentError) {
      // Two of these are expected rather than exceptional. `overpayment` means
      // a producer recorded the same money by hand before the webhook landed,
      // and `invoice_not_receivable` means it was voided mid-flight. Both are
      // logged and swallowed: returning non-2xx would make Stripe retry
      // forever against a state that will never accept the write.
      logWarn(
        {
          route: "connect-webhook",
          reason: error.code,
          invoiceId: invoice.id,
          sessionId,
        },
        "Card payment could not be filed against its invoice",
      );
      return { handled: false, reason: error.code };
    }
    throw error;
  }

  await prisma.clientInvoice.update({
    where: { id: invoice.id },
    data: {
      stripeCheckoutSessionId: sessionId,
      ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
    },
  });

  if (invoice.isDeposit) {
    await markDepositReceived(invoice.id, invoice.projectId, invoice.totalCents);
  }

  return { handled: true };
}

/**
 * Turn FundingStatus.depositReceived from a checkbox into a fact.
 *
 * The column predates any way to collect a deposit: a producer ticked it after
 * a check cleared, and nothing verified it. Now the deposit invoice going to
 * zero balance sets it, and the amount is what was actually received rather
 * than what was hoped for.
 *
 * `depositReceived` flips only on FULL settlement. A half-paid deposit is not
 * a received deposit, and the field feeds start-work readiness elsewhere: a
 * partial payment marking the job funded is how a shoot gets greenlit on money
 * that never fully arrived.
 */
async function markDepositReceived(
  invoiceId: string,
  projectId: string,
  totalCents: number,
): Promise<void> {
  const payments = await prisma.clientInvoicePayment.findMany({
    where: { invoiceId },
    select: {
      id: true,
      kind: true,
      amountCents: true,
      receivedAt: true,
      reversalOfPaymentId: true,
    },
  });
  const summary = summarizeInvoicePayments(totalCents, payments);
  const settled = summary.balanceCents <= 0;

  const { tenantId } = requireTenant();

  await prisma.fundingStatus.upsert({
    where: { tenantId_projectId: { tenantId, projectId } },
    create: {
      tenantId,
      projectId,
      depositReceived: settled,
      depositAmountCents: summary.receivedCents,
    },
    update: {
      depositReceived: settled,
      depositAmountCents: summary.receivedCents,
    },
  });
}
