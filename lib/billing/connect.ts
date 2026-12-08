/**
 * Connecting the workspace's own Stripe account so its clients can pay it.
 *
 * The direction matters and the two are easy to confuse. lib/billing/checkout.ts
 * moves money FROM the workspace TO Production Engine (the subscription).
 * This module moves money FROM the workspace's client TO the workspace (a
 * deposit). They share a Stripe API key and nothing else.
 *
 * Connect Standard, direct charges, no application fee:
 *  - Standard, so the production company keeps a full Stripe account it
 *    already understands, with its own dashboard, disputes and payout
 *    schedule. Express would put this product in the support path for every
 *    chargeback on a shoot it has no knowledge of.
 *  - Direct charges, so the charge exists on the company's account and this
 *    platform is never the merchant of record and never holds client money.
 *  - No `application_fee_amount`, because the product is sold by subscription
 *    (lib/billing/plan-tiers.ts). Adding a fee later is one parameter at
 *    session creation, not a change to any stored row.
 */
import type Stripe from "stripe";
import { prisma } from "../prisma";
import { requireTenant } from "../tenant-context";
import { getBillingAppUrl, getStripeClient, BillingConfigurationError } from "./stripe";
import {
  paymentAccountStatus,
  readStripeAccountFacts,
  type PaymentAccountStatus,
} from "./connect-status";

export class PaymentAccountError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus = 409) {
    super(message);
    this.name = "PaymentAccountError";
    this.httpStatus = httpStatus;
  }
}

export interface PaymentAccountView {
  connected: boolean;
  stripeAccountId: string | null;
  status: PaymentAccountStatus;
  statusSyncedAt: Date | null;
}

const ACCOUNT_SELECT = {
  id: true,
  stripeAccountId: true,
  chargesEnabled: true,
  payoutsEnabled: true,
  detailsSubmitted: true,
  disabledReason: true,
  statusSyncedAt: true,
} as const;

/** The tenant's row, or null when this workspace has never connected one. */
export async function getPaymentAccount() {
  requireTenant();
  return prisma.tenantPaymentAccount.findFirst({ select: ACCOUNT_SELECT });
}

/** The row folded into the one shape every caller renders or gates on. */
export async function getPaymentAccountView(): Promise<PaymentAccountView> {
  const row = await getPaymentAccount();
  return {
    connected: Boolean(row),
    stripeAccountId: row?.stripeAccountId ?? null,
    status: paymentAccountStatus(row),
    statusSyncedAt: row?.statusSyncedAt ?? null,
  };
}

/**
 * Can this workspace take a card today?
 *
 * Read from the mirrored row, not from Stripe. A public pay page hitting the
 * Stripe API on every render would put a third-party outage between a client
 * and a deposit; the webhook keeps the mirror fresh, and the worst case of a
 * stale mirror is one failed Checkout Session, which Stripe reports cleanly.
 */
export async function paymentAccountIsReady(): Promise<boolean> {
  const row = await getPaymentAccount();
  return paymentAccountStatus(row).ready;
}

/**
 * Start or resume Stripe onboarding, returning the URL to send the owner to.
 *
 * Account links are single-use and expire in minutes, so this is called fresh
 * every time the owner clicks Connect rather than stored. An account is
 * created only when none exists; clicking Connect twice must not leave a
 * workspace with two Stripe accounts, which is why the create and the row
 * write happen before the link is minted.
 */
export async function startPaymentAccountOnboarding(options: {
  /** Where Stripe returns the owner. Both URLs must be absolute. */
  returnUrl: string;
  refreshUrl: string;
  /** Prefills Stripe's form. Not authoritative; Stripe collects its own. */
  email?: string | null;
  businessName?: string | null;
}): Promise<{ url: string; stripeAccountId: string }> {
  const { tenantId } = requireTenant();
  const stripe = getStripeClient();

  const existing = await getPaymentAccount();
  let stripeAccountId = existing?.stripeAccountId ?? null;

  if (!stripeAccountId) {
    const created = await stripe.accounts.create({
      type: "standard",
      email: options.email ?? undefined,
      business_profile: options.businessName
        ? { name: options.businessName }
        : undefined,
      // The tenant id travels on the Stripe account so an account found in the
      // dashboard can be traced back to a workspace without a database lookup.
      // It is a breadcrumb, never an authorization: the webhook resolves the
      // tenant from our own row, not from this.
      metadata: { productionEngineTenantId: tenantId },
    });
    stripeAccountId = created.id;

    // Unchecked create: the scalar `tenantId` is written, never a nested
    // `tenant: { connect }`. The scoping extension stamps the same value at
    // runtime, but Prisma's generated types demand one or the other, and the
    // scalar is the form this repo uses everywhere so the two never disagree.
    await prisma.tenantPaymentAccount.create({
      data: {
        tenantId,
        stripeAccountId,
        ...readStripeAccountFacts(created),
        connectedAt: new Date(),
        statusSyncedAt: new Date(),
      },
    });
  }

  const link = await stripe.accountLinks.create({
    account: stripeAccountId,
    return_url: options.returnUrl,
    refresh_url: options.refreshUrl,
    type: "account_onboarding",
  });

  return { url: link.url, stripeAccountId };
}

/**
 * Pull the live account from Stripe and update the mirror.
 *
 * Called when the owner lands back from onboarding and from the settings
 * card's refresh, because `account.updated` can arrive after the redirect and
 * a settings page that still says "not finished" right after finishing reads
 * as a broken product.
 */
export async function refreshPaymentAccount(): Promise<PaymentAccountView> {
  const row = await getPaymentAccount();
  if (!row) return getPaymentAccountView();

  const stripe = getStripeClient();
  const account = await stripe.accounts.retrieve(row.stripeAccountId);
  const facts = readStripeAccountFacts(account as unknown as Stripe.Account);

  await prisma.tenantPaymentAccount.update({
    where: { id: row.id },
    data: { ...facts, statusSyncedAt: new Date() },
  });

  return {
    connected: true,
    stripeAccountId: row.stripeAccountId,
    status: paymentAccountStatus(facts),
    statusSyncedAt: new Date(),
  };
}

/**
 * Forget the connected account.
 *
 * The Stripe account itself is NOT deleted. It belongs to the production
 * company, it holds their transaction history, and a Standard account can be
 * connected to other platforms. Deleting it here would destroy something this
 * product does not own; dropping the row only stops offering card payment.
 */
export async function disconnectPaymentAccount(): Promise<void> {
  const row = await getPaymentAccount();
  if (!row) return;
  await prisma.tenantPaymentAccount.delete({ where: { id: row.id } });
}

/**
 * Absolute return/refresh URLs for the onboarding round trip.
 *
 * Reuses the billing app URL so onboarding cannot be redirected off-origin by
 * a caller-supplied value, and so a misconfigured deployment fails loudly at
 * BillingConfigurationError rather than sending an owner somewhere unexpected.
 */
export function onboardingUrls(): { returnUrl: string; refreshUrl: string } {
  const base = getBillingAppUrl();
  return {
    returnUrl: `${base}/app/settings?stripe_connect=return`,
    refreshUrl: `${base}/app/settings?stripe_connect=refresh`,
  };
}

export { BillingConfigurationError };
