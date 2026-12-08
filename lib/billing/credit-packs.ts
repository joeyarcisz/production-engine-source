/**
 * Prepaid AI credit packs.
 *
 * A pack is a one-time Stripe Checkout payment on the platform account that
 * buys AI credits (lib/ai/credits.ts) and nothing else: it never changes the
 * workspace's plan or status. The prices live here as inline Checkout prices,
 * so no Stripe catalog object has to exist before a pack can be sold, and the
 * server, never the request, decides what a pack costs and what it grants.
 *
 * Every pack keeps a margin with all of its credits spent, because a credit is
 * $1 of AI at list price and the cheapest pack sells it for $2.
 */
import type { TenantStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BillingConflictError, ensureStripeCustomer } from "./checkout";
import { getBillingAppUrl, getStripeClient } from "./stripe";

export const CREDIT_PACK_IDS = ["credits_4", "credits_10", "credits_50"] as const;
export type CreditPackId = (typeof CREDIT_PACK_IDS)[number];

export interface CreditPack {
  id: CreditPackId;
  credits: number;
  priceCents: number;
}

export const CREDIT_PACKS: readonly CreditPack[] = [
  { id: "credits_4", credits: 4, priceCents: 1_000 },
  { id: "credits_10", credits: 10, priceCents: 2_500 },
  { id: "credits_50", credits: 50, priceCents: 10_000 },
];

/** Marks a Checkout session as a credit pack in its metadata. */
export const CREDIT_PACK_SESSION_KIND = "ai_credit_pack";

/** Shown on the Checkout page and next to the buy buttons. */
export const CREDIT_PACK_TERMS = "Credits you buy don't expire and aren't refundable.";

export function creditPackById(id: string | undefined): CreditPack | undefined {
  return CREDIT_PACKS.find((pack) => pack.id === id);
}

/**
 * Only a workspace that can spend credits can buy them. SUSPENDED and CANCELED
 * workspaces are read-only (lib/ai/spend-policy.ts), so a pack bought there
 * would take money for AI that cannot run.
 */
const BUYING_STATUSES: ReadonlySet<TenantStatus> = new Set([
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  // The Free plan includes no AI, so a pack is the only way a Free workspace
  // runs it, paid for before it runs.
  "FREE",
]);

export function canBuyCreditPacks(status: TenantStatus): boolean {
  return BUYING_STATUSES.has(status);
}

export const READ_ONLY_PACK_MESSAGE =
  "This workspace is read-only. Choose a plan in Plan & Billing before buying AI credits.";

export interface CreditPackCheckoutInput {
  tenantId: string;
  email: string;
  packId: CreditPackId;
  idempotencyKey: string;
}

export async function createCreditPackCheckout(input: CreditPackCheckoutInput): Promise<string> {
  const pack = creditPackById(input.packId);
  if (!pack) throw new BillingConflictError("That credit pack does not exist.");
  const tenant = await prisma.tenant.findUnique({
    where: { id: input.tenantId },
    select: { id: true, name: true, status: true, stripeCustomerId: true },
  });
  if (!tenant) throw new BillingConflictError("Billing account not found.");
  if (!canBuyCreditPacks(tenant.status)) throw new BillingConflictError(READ_ONLY_PACK_MESSAGE);

  const stripe = getStripeClient();
  // The customer is what ties a refund or a dispute on this payment back to
  // the workspace (lib/billing/stripe-webhook.ts), so it is set before Checkout.
  const customerId = await ensureStripeCustomer(stripe, tenant, input.email);
  const appUrl = getBillingAppUrl();
  const metadata = {
    productionEngineTenantId: tenant.id,
    kind: CREDIT_PACK_SESSION_KIND,
    creditPackId: pack.id,
  };
  const name = `${pack.credits} AI credits`;
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      // Cards only; Apple Pay and Google Pay ride on card. A US bank debit can
      // fail or be returned days later, and Stripe charges a fee for that and
      // for a bank dispute with nothing collected: a cost a pack never covers.
      payment_method_types: ["card"],
      client_reference_id: tenant.id,
      customer: customerId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: pack.priceCents,
            product_data: {
              name,
              description: `Production Engine AI credits. One credit is $1 of AI. ${CREDIT_PACK_TERMS}`,
            },
          },
        },
      ],
      payment_intent_data: { description: name, metadata },
      metadata,
      custom_text: { submit: { message: CREDIT_PACK_TERMS } },
      success_url: `${appUrl}/app/settings?credits=success`,
      cancel_url: `${appUrl}/app/settings?credits=canceled`,
    },
    // The pack is in the key, so a client reusing a key for another pack gets
    // a new session for that pack, not the first pack's cached page.
    { idempotencyKey: `pe-credit-pack:${tenant.id}:${pack.id}:${input.idempotencyKey}` },
  );

  if (!session.url) throw new BillingConflictError("Stripe did not return a Checkout URL.");
  return session.url;
}
