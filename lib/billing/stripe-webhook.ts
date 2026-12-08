import { Prisma, type PlanTierKey, type TenantStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { logError } from "../logger";
import { isConfiguredExtraOperatorPriceId } from "./catalog";
import {
  freezeCreditsForDispute,
  grantIncludedCredits,
  grantPackCredits,
  releaseDisputeFreeze,
  takeBackRefundedCredits,
  workspaceHoldsPackPayment,
  type InvoicePlanLine,
} from "../ai/credits";
import { CREDIT_PACK_SESSION_KIND, creditPackById } from "./credit-packs";
import {
  mapSubscriptionStatus,
  planTierForPrice,
  record,
  str,
  subscriptionItems,
  syncTenantBilling,
  type StripeBillingReader,
} from "./subscription-sync";
import { landOnFree } from "./free-plan";

export interface StripeEventLike {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

export interface ProcessResult {
  received: true;
  duplicate: boolean;
  handled: boolean;
  tenantId?: string;
}

export class StripeTenantResolutionError extends Error {
  constructor(tenantId: string) {
    super(`Stripe event references tenant ${tenantId}, but that tenant is not available yet.`);
    this.name = "StripeTenantResolutionError";
  }
}

function metadataFor(obj: Record<string, unknown>): Record<string, unknown> {
  return record(obj.metadata);
}

function subscriptionIdFor(obj: Record<string, unknown>): string | undefined {
  return (
    str(obj.subscription) ??
    str(record(record(obj.parent).subscription_details).subscription)
  );
}

async function tenantForStripeObject(
  obj: Record<string, unknown>,
  options: { retryMissingMetadataTenant?: boolean } = {},
) {
  const metadataTenantId =
    str(metadataFor(obj).productionEngineTenantId) ?? str(metadataFor(obj).tenantId);
  if (metadataTenantId) {
    const tenant = await prisma.tenant.findUnique({ where: { id: metadataTenantId } });
    if (!tenant && options.retryMissingMetadataTenant) {
      throw new StripeTenantResolutionError(metadataTenantId);
    }
    if (tenant) return tenant;
  }

  const subscriptionId = str(obj.id)?.startsWith("sub_")
    ? str(obj.id)
    : subscriptionIdFor(obj);
  const customerId = str(obj.customer);
  const candidates = [
    ...(subscriptionId ? [{ stripeSubscriptionId: subscriptionId }] : []),
    ...(customerId ? [{ stripeCustomerId: customerId }] : []),
  ];
  if (candidates.length === 0) return null;
  return prisma.tenant.findFirst({ where: { OR: candidates } });
}

/**
 * `stripe` is optional so the transitions stay testable from a bare payload.
 * The route passes the real client, and with it every subscription and invoice
 * event stops being the STATE and becomes only the TRIGGER: the handler reads
 * the customer's subscriptions back from Stripe and writes what it finds
 * (lib/billing/subscription-sync.ts). Stripe does not deliver events in order,
 * so a payload is a fact about the past; the read is the fact about now.
 */
export async function processStripeEvent(
  event: StripeEventLike,
  stripe?: StripeBillingReader,
): Promise<ProcessResult> {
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

  const applied = await applyTransition(event, stripe);
  await prisma.stripeEvent.update({
    where: { id: event.id },
    data: { processedAt: new Date() },
  });
  return { received: true, duplicate: false, handled: applied.handled, tenantId: applied.tenantId };
}

const LIVE_TENANT_STATUSES: ReadonlySet<TenantStatus> = new Set(["ACTIVE", "PAST_DUE"]);

/**
 * Is this event about a subscription OTHER than the one the workspace is
 * living on? Resolving the tenant through metadata means a late `deleted` for
 * a subscription the customer replaced months ago still finds the workspace,
 * and would cancel somebody who is paying. An event may only move a live
 * workspace onto a different subscription when that subscription is itself
 * live; a dead stranger is ignored.
 */
function isForeignDeadSubscription(
  tenant: { status: TenantStatus; stripeSubscriptionId: string | null },
  eventSubscriptionId: string | undefined,
  eventStatus: TenantStatus | null,
): boolean {
  if (!tenant.stripeSubscriptionId || !eventSubscriptionId) return false;
  if (tenant.stripeSubscriptionId === eventSubscriptionId) return false;
  if (!LIVE_TENANT_STATUSES.has(tenant.status)) return false;
  return !eventStatus || !LIVE_TENANT_STATUSES.has(eventStatus);
}

/**
 * The plan line of an invoice: its tier and the period it pays for. Extra
 * seats and anything that is not a plan price are skipped. Reads the price
 * from both the newer `pricing.price_details.price` shape and the older
 * `price` object, whichever API version signed the event.
 */
async function invoicePlanLine(
  obj: Record<string, unknown>,
): Promise<{ planTier: PlanTierKey; line: InvoicePlanLine } | null> {
  const lines = record(obj.lines).data;
  if (!Array.isArray(lines)) return null;
  for (const raw of lines.map(record)) {
    const priceId =
      str(record(record(raw.pricing).price_details).price) ??
      str(record(raw.price).id) ??
      str(raw.price);
    if (!priceId || isConfiguredExtraOperatorPriceId(priceId)) continue;
    const period = record(raw.period);
    if (typeof period.start !== "number" || typeof period.end !== "number") continue;
    const planTier = await planTierForPrice(priceId);
    if (!planTier) continue;
    return {
      planTier,
      line: { priceId, periodStartSeconds: period.start, periodEndSeconds: period.end },
    };
  }
  return null;
}

/**
 * A paid plan invoice brings that month's included AI credits
 * (lib/ai/credits.ts). Only for the subscription the workspace lives on after
 * the sync, so a stale or foreign subscription's invoice grants nothing.
 */
async function grantInvoiceCredits(
  event: StripeEventLike,
  obj: Record<string, unknown>,
  tenantId: string,
): Promise<void> {
  if (event.type !== "invoice.paid") return;
  const invoiceId = str(obj.id);
  const invoiceSubscriptionId = subscriptionIdFor(obj);
  if (!invoiceId || !invoiceSubscriptionId) return;
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { stripeSubscriptionId: true },
  });
  if (tenant?.stripeSubscriptionId !== invoiceSubscriptionId) {
    // Safe for the owner (nothing is granted), but a customer who paid is
    // owed credits, so it must not pass silently.
    logError(
      { route: "lib/billing/stripe-webhook.grantInvoiceCredits (NO CREDITS GRANTED)", tenantId },
      new Error(`Invoice ${invoiceId} paid for ${invoiceSubscriptionId}, not the workspace's subscription.`),
    );
    return;
  }
  const plan = await invoicePlanLine(obj);
  if (!plan) {
    logError(
      { route: "lib/billing/stripe-webhook.grantInvoiceCredits (NO CREDITS GRANTED)", tenantId },
      new Error(`Invoice ${invoiceId} has no plan line this catalog knows.`),
    );
    return;
  }
  await grantIncludedCredits({
    tenantId,
    invoiceId,
    billingReason: str(obj.billing_reason),
    amountPaidCents: typeof obj.amount_paid === "number" ? obj.amount_paid : 0,
    planTier: plan.planTier,
    line: plan.line,
  });
}

/**
 * The workspace behind a charge, given the charge or its id. A dispute
 * carries its charge, not its customer, so an unexpanded charge is read back
 * from Stripe for its customer. A charge that cannot be read is an error, not
 * a skip: a dispute or refund missed here leaves credits spendable on money
 * that went back, so the event fails and Stripe retries it.
 */
async function tenantForCharge(
  charge: unknown,
  stripe?: StripeBillingReader,
) {
  let customerId = str(record(charge).customer);
  const chargeId = str(charge) ?? str(record(charge).id);
  if (!customerId && chargeId) {
    if (!stripe?.charges) {
      throw new Error(`Cannot read charge ${chargeId}: no Stripe client to look up its customer.`);
    }
    customerId = str(record(await stripe.charges.retrieve(chargeId)).customer);
  }
  if (!customerId) return null;
  return prisma.tenant.findFirst({ where: { stripeCustomerId: customerId } });
}

/**
 * The workspace a disputed or refunded charge belongs to: by its customer,
 * or, when no workspace has that customer any more, by the workspace a credit
 * pack's payment names in its metadata (credit-packs.ts sets it), confirmed
 * against that workspace's own pack grant. Without the second step a pack
 * refunded after a customer change would leave its credits in place.
 */
async function tenantForChargeOrPack(
  charge: unknown,
  paymentIntentId: string | undefined,
  metadataTenantId: string | undefined,
  stripe?: StripeBillingReader,
) {
  const byCustomer = await tenantForCharge(charge, stripe);
  if (byCustomer || !paymentIntentId) return byCustomer;
  let tenantId = metadataTenantId;
  if (!tenantId && stripe?.paymentIntents) {
    const intent = record(await stripe.paymentIntents.retrieve(paymentIntentId));
    tenantId = str(metadataFor(intent).productionEngineTenantId);
  }
  if (!tenantId || !(await workspaceHoldsPackPayment(tenantId, paymentIntentId))) return null;
  return prisma.tenant.findUnique({ where: { id: tenantId } });
}

/**
 * A one-time Checkout payment on the platform account. A credit pack grants
 * its credits once its money has cleared, keyed by its payment so the
 * completed and delayed-payment events grant once between them. Any other
 * one-time payment is nothing this webhook sells and changes nothing.
 */
async function applyPaymentSession(
  event: StripeEventLike,
  obj: Record<string, unknown>,
  tenant: { id: string; stripeCustomerId: string | null },
): Promise<{ handled: boolean; tenantId?: string }> {
  const metadata = metadataFor(obj);
  const sessionId = str(obj.id) ?? "(no id)";
  const pack =
    str(metadata.kind) === CREDIT_PACK_SESSION_KIND
      ? creditPackById(str(metadata.creditPackId))
      : undefined;
  if (!pack) {
    logError(
      { route: "lib/billing/stripe-webhook.applyPaymentSession (NOT A CREDIT PACK)", tenantId: tenant.id },
      new Error(`Checkout session ${sessionId} is a one-time payment this webhook does not sell.`),
    );
    return { handled: false, tenantId: tenant.id };
  }
  if (str(obj.mode) !== "payment") {
    // Packs are sold only as one-time payments (credit-packs.ts). Pack
    // metadata on any other session is not a pack sale, and retrying it would
    // never succeed, so it is logged and left alone.
    logError(
      { route: "lib/billing/stripe-webhook.applyPaymentSession (NOT A ONE-TIME PAYMENT)", tenantId: tenant.id },
      new Error(`Checkout session ${sessionId} carries credit pack metadata in ${str(obj.mode) ?? "no"} mode.`),
    );
    return { handled: false, tenantId: tenant.id };
  }
  const paid =
    event.type === "checkout.session.async_payment_succeeded" ||
    (event.type === "checkout.session.completed" && str(obj.payment_status) === "paid");
  if (!paid) return { handled: true, tenantId: tenant.id };

  const paymentIntentId = str(obj.payment_intent) ?? str(record(obj.payment_intent).id);
  if (!paymentIntentId) {
    // Paid, but with nothing to key the grant on. The customer is owed
    // credits, so fail loudly and let Stripe retry rather than skip.
    throw new Error(`Paid credit pack session ${sessionId} has no payment intent.`);
  }
  if (str(obj.currency) !== "usd") {
    logError(
      { route: "lib/billing/stripe-webhook.applyPaymentSession (NO CREDITS GRANTED)", tenantId: tenant.id },
      new Error(`Credit pack session ${sessionId} was paid in ${str(obj.currency) ?? "no currency"}, not usd.`),
    );
    return { handled: false, tenantId: tenant.id };
  }
  const customerId = str(obj.customer);
  if (customerId && tenant.stripeCustomerId && customerId !== tenant.stripeCustomerId) {
    // A refund or dispute on this payment finds the workspace by customer, so
    // a different customer here would let one slip past (stripe-webhook's
    // charge cases). The credits are still owed for the payment.
    logError(
      { route: "lib/billing/stripe-webhook.applyPaymentSession (CUSTOMER MISMATCH)", tenantId: tenant.id },
      new Error(`Credit pack session ${sessionId} was paid by ${customerId}, not ${tenant.stripeCustomerId}.`),
    );
  }
  await rememberCustomer(tenant, customerId);
  await grantPackCredits({
    tenantId: tenant.id,
    paymentIntentId,
    packCredits: pack.credits,
    packPriceCents: pack.priceCents,
    amountPaidCents: typeof obj.amount_total === "number" ? obj.amount_total : 0,
  });
  return { handled: true, tenantId: tenant.id };
}

/** Record the customer id if the tenant has none, so a sync can list by it. */
async function rememberCustomer(
  tenant: { id: string; stripeCustomerId: string | null },
  customerId: string | undefined,
): Promise<void> {
  if (tenant.stripeCustomerId || !customerId) return;
  await prisma.tenant.update({ where: { id: tenant.id }, data: { stripeCustomerId: customerId } });
}

async function applyTransition(
  event: StripeEventLike,
  stripe?: StripeBillingReader,
): Promise<{ handled: boolean; tenantId?: string }> {
  const obj = event.data.object ?? {};

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.async_payment_failed": {
      const metadata = metadataFor(obj);
      const tenantId =
        str(obj.client_reference_id) ??
        str(metadata.productionEngineTenantId) ??
        str(metadata.tenantId);
      if (!tenantId) return { handled: false };
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) throw new StripeTenantResolutionError(tenantId);

      // A one-time payment buys credits and nothing else. It must never reach
      // the plan write below, which would mark a trial or canceled workspace
      // ACTIVE for the price of a credit pack.
      if (str(obj.mode) === "payment" || str(metadata.kind) === CREDIT_PACK_SESSION_KIND) {
        return applyPaymentSession(event, obj, tenant);
      }

      const paymentStatus = str(obj.payment_status);
      const paid =
        event.type === "checkout.session.async_payment_succeeded" ||
        paymentStatus === "paid" ||
        paymentStatus === "no_payment_required";
      const failed = event.type === "checkout.session.async_payment_failed";
      // A session is one attempt, not the workspace. A delayed-payment
      // attempt that fails after the customer already paid another way must
      // not drag the paying workspace into dunning or repoint it.
      const sessionSubscriptionId = str(obj.subscription);
      if (
        !paid &&
        tenant.stripeSubscriptionId &&
        sessionSubscriptionId !== tenant.stripeSubscriptionId &&
        LIVE_TENANT_STATUSES.has(tenant.status)
      ) {
        return { handled: false, tenantId };
      }
      const planTier = await planTierForPrice(str(metadata.priceId));
      await prisma.tenant.update({
        where: { id: tenantId },
        data: {
          ...(paid ? { status: "ACTIVE" as const } : {}),
          ...(failed ? { status: "PAST_DUE" as const } : {}),
          stripeCustomerId: str(obj.customer) ?? tenant.stripeCustomerId,
          stripeSubscriptionId: str(obj.subscription) ?? tenant.stripeSubscriptionId,
          ...(planTier ? { planTier } : {}),
        },
      });
      // The payload write gets the customer onto the row; Stripe then has the
      // last word on what that customer's subscription actually is.
      if (stripe) await syncTenantBilling(tenantId, stripe);
      return { handled: true, tenantId };
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const tenant = await tenantForStripeObject(obj, { retryMissingMetadataTenant: true });
      if (!tenant) return { handled: false };
      if (stripe) {
        await rememberCustomer(tenant, str(obj.customer));
        await syncTenantBilling(tenant.id, stripe);
        return { handled: true, tenantId: tenant.id };
      }
      const items = subscriptionItems(obj);
      let planTier: PlanTierKey | undefined;
      for (const item of items) {
        if (!item.priceId || isConfiguredExtraOperatorPriceId(item.priceId)) continue;
        planTier = await planTierForPrice(item.priceId);
        if (planTier) break;
      }
      const extraSeatItems = items.filter(
        (item) => item.priceId && isConfiguredExtraOperatorPriceId(item.priceId),
      );
      const extraSeatCount = extraSeatItems.reduce((sum, item) => sum + item.quantity, 0);
      const status =
        event.type === "customer.subscription.deleted"
          ? "CANCELED"
          : mapSubscriptionStatus(str(obj.status) ?? "");
      if (isForeignDeadSubscription(tenant, str(obj.id), status)) {
        return { handled: false, tenantId: tenant.id };
      }
      const periodEndSeconds =
        typeof obj.current_period_end === "number"
          ? obj.current_period_end
          : items.find((item) => item.currentPeriodEnd)?.currentPeriodEnd;

      const data = {
        ...(items.length > 0 ? { extraSeatCount } : {}),
        ...(periodEndSeconds ? { currentPeriodEnd: new Date(periodEndSeconds * 1000) } : {}),
        stripeSubscriptionId: str(obj.id) ?? tenant.stripeSubscriptionId,
        stripeCustomerId: str(obj.customer) ?? tenant.stripeCustomerId,
      };
      // An ended subscription lands on Free through the same door the sync
      // uses (lib/billing/free-plan.ts), so this payload-only path cannot
      // leave a workspace CANCELED that the sync would have put on Free.
      // A workspace the idle sweep released stays released, as in the sync.
      if (status === "CANCELED") {
        const landing = await landOnFree({
          tenantId: tenant.id,
          where: { freeReleasedAt: null },
          overflowStatus: "CANCELED",
          data,
        });
        if (landing === "unchanged") await prisma.tenant.update({ where: { id: tenant.id }, data });
        return { handled: true, tenantId: tenant.id };
      }
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: {
          ...data,
          ...(status ? { status } : {}),
          ...(planTier ? { planTier } : {}),
        },
      });
      return { handled: true, tenantId: tenant.id };
    }

    case "invoice.paid":
    case "invoice.payment_failed": {
      const tenant = await tenantForStripeObject(obj);
      if (!tenant) return { handled: false };
      // A one-off invoice says nothing about the subscription. Without this a
      // paid day-rate invoice would reopen a canceled workspace.
      const billingReason = str(obj.billing_reason);
      if (billingReason && !billingReason.startsWith("subscription")) {
        return { handled: false, tenantId: tenant.id };
      }
      if (stripe) {
        await rememberCustomer(tenant, str(obj.customer));
        await syncTenantBilling(tenant.id, stripe);
        await grantInvoiceCredits(event, obj, tenant.id);
        return { handled: true, tenantId: tenant.id };
      }
      const invoiceSubscriptionId = subscriptionIdFor(obj);
      if (
        tenant.stripeSubscriptionId &&
        invoiceSubscriptionId &&
        invoiceSubscriptionId !== tenant.stripeSubscriptionId
      ) {
        return { handled: false, tenantId: tenant.id };
      }
      const paid = event.type === "invoice.paid";
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: {
          status: paid ? "ACTIVE" : "PAST_DUE",
          stripeSubscriptionId: subscriptionIdFor(obj) ?? tenant.stripeSubscriptionId,
        },
      });
      await grantInvoiceCredits(event, obj, tenant.id);
      return { handled: true, tenantId: tenant.id };
    }

    // A disputed payment may be returned, and AI spent from it cannot be, so
    // the workspace's unspent credits are frozen and its AI stops until the
    // dispute closes. A won dispute gives them back and turns AI on again; a
    // lost one leaves them gone with the money and AI off until the owner
    // clears it (disputeHoldsAi in lib/ai/credits.ts).
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const tenant = await tenantForChargeOrPack(
        obj.charge,
        str(obj.payment_intent) ?? str(record(obj.payment_intent).id),
        str(metadataFor(record(obj.charge)).productionEngineTenantId),
        stripe,
      );
      const disputeId = str(obj.id);
      if (!tenant || !disputeId) return { handled: false };
      if (event.type === "charge.dispute.created") {
        await freezeCreditsForDispute(tenant.id, disputeId);
      } else if (str(obj.status) === "won") {
        await releaseDisputeFreeze(tenant.id, disputeId);
      }
      return { handled: true, tenantId: tenant.id };
    }

    // A refunded payment takes back unspent credits worth what was refunded,
    // and ends a yearly plan's remaining monthly credits.
    case "charge.refunded": {
      // The event carries the whole charge, so its customer is already here.
      // No customer and no pack grant means a guest payment no workspace made.
      const paymentIntentId = str(obj.payment_intent) ?? str(record(obj.payment_intent).id);
      const tenant = await tenantForChargeOrPack(
        { customer: str(obj.customer) ?? null },
        paymentIntentId,
        str(metadataFor(obj).productionEngineTenantId),
        stripe,
      );
      const chargeId = str(obj.id);
      const refundedTotal = typeof obj.amount_refunded === "number" ? obj.amount_refunded : 0;
      if (!tenant || !chargeId) return { handled: false };
      await takeBackRefundedCredits(tenant.id, chargeId, refundedTotal, {
        paymentIntentId,
        amountCents: typeof obj.amount === "number" ? obj.amount : undefined,
      });
      return { handled: true, tenantId: tenant.id };
    }

    default:
      return { handled: false };
  }
}
