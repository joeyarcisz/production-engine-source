/**
 * Server side of the invoice pay link: mint it, revoke it, load it, charge it.
 *
 * The rules about whether a link is payable live in
 * lib/client-invoice-pay-link.ts and are not repeated here. This module does
 * the I/O those rules need: read the invoice with its payments, read the
 * workspace's connected Stripe account, and open a Checkout Session on that
 * account when the rules say yes.
 *
 * One deliberate omission: nothing here records a payment. The webhook does
 * that, through the same `recordClientInvoicePayment` a producer's manual
 * entry goes through. A card payment that wrote its own ledger row would be a
 * second way for money to enter the system, and the second way is always the
 * one that gets the overpayment guard, the reversal path or the idempotency
 * key subtly wrong.
 */
import type Stripe from "stripe";
import { prisma } from "./prisma";
import { getWorkspaceBrand } from "./tenant-branding";
import { requireTenant } from "./tenant-context";
import { generatePublicToken } from "./tokens";
import { summarizeInvoicePayments } from "./client-invoice-payment";
import { paymentAccountStatus } from "./billing/connect-status";
import { getStripeClient, getBillingAppUrl } from "./billing/stripe";
import { quickBooksInvoiceLink } from "./quickbooks-sync";
import {
  canMintPayLink,
  amountDueCents,
  decidePayLink,
  payLinkDefaultExpiry,
  payLinkUrl,
  type PayLinkDecision,
} from "./client-invoice-pay-link";

export class PayLinkError extends Error {
  readonly httpStatus: number;

  constructor(message: string, httpStatus = 409) {
    super(message);
    this.name = "PayLinkError";
    this.httpStatus = httpStatus;
  }
}

const INVOICE_SELECT = {
  id: true,
  number: true,
  projectId: true,
  status: true,
  totalCents: true,
  currency: true,
  dueAt: true,
  memo: true,
  isDeposit: true,
  payToken: true,
  payTokenExpiresAt: true,
  payTokenRevokedAt: true,
} as const;

/** The invoice plus the two things the decision needs that are not on it. */
async function loadDecisionInputs(invoiceId: string) {
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    select: INVOICE_SELECT,
  });
  if (!invoice) return null;

  const [payments, account] = await Promise.all([
    prisma.clientInvoicePayment.findMany({
      where: { invoiceId: invoice.id },
      // `id` and `receivedAt` are not optional decoration: summarizeInvoicePayments
      // builds its reversed-payment set from `reversalOfPaymentId -> id`, so a
      // select without `id` silently counts reversed receipts as live money and
      // reports a paid invoice as still owing.
      select: {
        id: true,
        kind: true,
        amountCents: true,
        receivedAt: true,
        reversalOfPaymentId: true,
      },
    }),
    prisma.tenantPaymentAccount.findFirst({
      select: {
        stripeAccountId: true,
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
        disabledReason: true,
      },
    }),
  ]);

  const summary = summarizeInvoicePayments(invoice.totalCents, payments);
  return {
    invoice,
    paidCents: summary.receivedCents,
    account,
    accountReady: paymentAccountStatus(account).ready,
  };
}

/** One row on the client portal's Invoices card. */
export interface PortalInvoiceView {
  id: string;
  number: string;
  status: "sent" | "paid" | "overdue";
  currency: string;
  totalCents: number;
  paidCents: number;
  dueCents: number;
  dueAt: Date | null;
  isDeposit: boolean;
  memo: string | null;
  /** The QuickBooks-hosted view-and-pay URL for this invoice; null until QuickBooks has one. */
  payUrl: string | null;
  /** Why there is no pay button, in client-facing words. */
  clientMessage: string | null;
}

/**
 * Every invoice the client should see for a project. Drafts are the
 * producer's business and voided invoices are noise; sent, overdue and paid
 * are the client's money story.
 *
 * The client pays the QuickBooks invoice. Each row carries the QuickBooks
 * view-and-pay link once the invoice has been exported and QuickBooks has
 * issued one, so the portal and the QuickBooks email open the same page. The
 * card first linked the in-app card checkout, which is not how this
 * workspace's money moves.
 */
export async function loadPortalInvoices(projectId: string): Promise<PortalInvoiceView[]> {
  const invoices = await prisma.clientInvoice.findMany({
    where: { projectId, status: { in: ["sent", "overdue", "paid"] } },
    orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
    select: {
      ...INVOICE_SELECT,
      payments: {
        select: {
          id: true,
          kind: true,
          amountCents: true,
          receivedAt: true,
          reversalOfPaymentId: true,
        },
      },
    },
  });
  if (invoices.length === 0) return [];

  const rows: PortalInvoiceView[] = [];
  for (const invoice of invoices) {
    const paidCents = summarizeInvoicePayments(invoice.totalCents, invoice.payments).receivedCents;
    const settled = invoice.status === "paid" || amountDueCents({ totalCents: invoice.totalCents, paidCents }) <= 0;
    // Sequential on purpose: a link not yet stored means one QuickBooks read,
    // and QuickBooks throttles a burst of them.
    const qb = settled ? { qbInvoiceId: null, qbInvoiceLink: null } : await quickBooksInvoiceLink(invoice.id);
    rows.push({
      id: invoice.id,
      number: invoice.number,
      status: invoice.status as "sent" | "paid" | "overdue",
      currency: invoice.currency,
      totalCents: invoice.totalCents,
      paidCents,
      dueCents: amountDueCents({ totalCents: invoice.totalCents, paidCents }),
      dueAt: invoice.dueAt,
      isDeposit: invoice.isDeposit,
      memo: invoice.memo,
      payUrl: qb.qbInvoiceLink,
      // "Settled" is a state, not a refusal, so a paid invoice carries no
      // message and the card shows the paid chip instead.
      clientMessage: settled || qb.qbInvoiceLink
        ? null
        : qb.qbInvoiceId
          ? "This invoice is in QuickBooks. Use the link in the QuickBooks email to view and pay it."
          : "This invoice has not been sent from QuickBooks yet.",
    });
  }
  return rows;
}

/**
 * Mint (or rotate) the pay link for an issued invoice.
 *
 * Rotating replaces the token, which is the revoke: the old URL stops
 * resolving the moment the column changes, so a link sent to the wrong address
 * is retracted by minting a new one rather than by asking the recipient to
 * forget it.
 */
export async function mintPayLink(
  invoiceId: string,
  options: { expiresAt?: Date | null } = {},
): Promise<{ url: string; token: string; expiresAt: Date | null }> {
  requireTenant();
  const loaded = await loadDecisionInputs(invoiceId);
  if (!loaded) throw new PayLinkError("Invoice not found.", 404);

  const allowed = canMintPayLink({
    status: loaded.invoice.status,
    totalCents: loaded.invoice.totalCents,
    paidCents: loaded.paidCents,
  });
  if (!allowed.ok) throw new PayLinkError(allowed.message);

  // Minting is allowed before Stripe is connected on purpose: the producer can
  // prepare the link, and the public page tells the client to arrange payment
  // another way until the account is live. Refusing the mint would make the
  // whole control disappear with no explanation of what to fix.
  const token = generatePublicToken();
  const expiresAt =
    options.expiresAt === undefined ? payLinkDefaultExpiry() : options.expiresAt;

  await prisma.clientInvoice.update({
    where: { id: invoiceId },
    data: { payToken: token, payTokenExpiresAt: expiresAt, payTokenRevokedAt: null },
  });

  return { url: payLinkUrl(getBillingAppUrl(), token), token, expiresAt };
}

/** Stop an outstanding link without minting a replacement. */
export async function revokePayLink(invoiceId: string): Promise<void> {
  requireTenant();
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    select: { id: true, payToken: true },
  });
  if (!invoice) throw new PayLinkError("Invoice not found.", 404);
  if (!invoice.payToken) return;
  await prisma.clientInvoice.update({
    where: { id: invoice.id },
    data: { payTokenRevokedAt: new Date() },
  });
}

export interface PublicPayView {
  invoiceNumber: string;
  projectName: string;
  companyName: string;
  logoUrl: string | null;
  accentColor: string | null;
  currency: string;
  totalCents: number;
  paidCents: number;
  dueAt: Date | null;
  isDeposit: boolean;
  memo: string | null;
  decision: PayLinkDecision;
}

/**
 * Everything the public page renders, and nothing else.
 *
 * The client sees what they are paying for and what it costs. They do not see
 * the project's budget, the contact record, the internal memo trail, or
 * whether other invoices exist. `memo` is included because the deposit action
 * writes a client-safe label there ("Deposit (50% of approved project value)")
 * and hiding it would leave the client guessing what the number is.
 */
export async function loadPublicPayView(
  invoiceId: string,
  now: Date = new Date(),
): Promise<PublicPayView | null> {
  const loaded = await loadDecisionInputs(invoiceId);
  if (!loaded) return null;

  const [project, brand] = await Promise.all([
    prisma.project.findFirst({
      where: { id: loaded.invoice.projectId },
      select: { name: true },
    }),
    getWorkspaceBrand(),
  ]);

  return {
    invoiceNumber: loaded.invoice.number,
    projectName: project?.name ?? "Production",
    companyName: brand.companyName,
    logoUrl: brand.logoUrl,
    accentColor: brand.accentColor,
    currency: loaded.invoice.currency,
    totalCents: loaded.invoice.totalCents,
    paidCents: loaded.paidCents,
    dueAt: loaded.invoice.dueAt,
    isDeposit: loaded.invoice.isDeposit,
    memo: loaded.invoice.memo,
    decision: decidePayLink(
      {
        status: loaded.invoice.status,
        totalCents: loaded.invoice.totalCents,
        paidCents: loaded.paidCents,
        payToken: loaded.invoice.payToken,
        payTokenExpiresAt: loaded.invoice.payTokenExpiresAt,
        payTokenRevokedAt: loaded.invoice.payTokenRevokedAt,
      },
      loaded.accountReady,
      now,
    ),
  };
}

/**
 * Open a Checkout Session for the outstanding balance and return its URL.
 *
 * `stripeAccount` on the request options is what makes this a DIRECT charge:
 * the session, the PaymentIntent and the money all exist on the production
 * company's account, and this platform is not in the flow. The metadata is how
 * the webhook finds its way back to the invoice; the tenant is resolved from
 * the connected account row rather than trusted from here, so a forged
 * metadata value cannot file a payment against another workspace.
 */
export async function createPayCheckoutSession(
  invoiceId: string,
  now: Date = new Date(),
): Promise<{ url: string } | { refusal: PayLinkDecision }> {
  const { tenantId } = requireTenant();
  const loaded = await loadDecisionInputs(invoiceId);
  if (!loaded) throw new PayLinkError("Invoice not found.", 404);

  const decision = decidePayLink(
    {
      status: loaded.invoice.status,
      totalCents: loaded.invoice.totalCents,
      paidCents: loaded.paidCents,
      payToken: loaded.invoice.payToken,
      payTokenExpiresAt: loaded.invoice.payTokenExpiresAt,
      payTokenRevokedAt: loaded.invoice.payTokenRevokedAt,
    },
    loaded.accountReady,
    now,
  );
  if (!decision.payable) return { refusal: decision };

  const account = loaded.account;
  // decidePayLink already refused when the account is not ready, so this is a
  // type narrowing rather than a second policy decision.
  if (!account) return { refusal: decision as PayLinkDecision };

  const stripe = getStripeClient();
  const base = getBillingAppUrl();
  const backToLink = `${base}/invoice/${loaded.invoice.payToken}`;

  const label = loaded.invoice.isDeposit
    ? `Deposit · ${loaded.invoice.number}`
    : `Invoice ${loaded.invoice.number}`;

  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      // Card only in this first pass. ACH (`us_bank_account`) is a one-entry
      // change here, but it settles days later and would need the pending
      // state surfaced to the producer before it is honest to offer it.
      payment_method_types: ["card"],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: loaded.invoice.currency.toLowerCase(),
            unit_amount: decision.amountDueCents,
            product_data: { name: label },
          },
        },
      ],
      success_url: `${backToLink}?paid=1`,
      cancel_url: backToLink,
      metadata: {
        productionEngineInvoiceId: loaded.invoice.id,
        productionEngineTenantId: tenantId,
      },
      payment_intent_data: {
        description: label,
        metadata: {
          productionEngineInvoiceId: loaded.invoice.id,
          productionEngineTenantId: tenantId,
        },
      },
    },
    { stripeAccount: account.stripeAccountId },
  );

  await prisma.clientInvoice.update({
    where: { id: loaded.invoice.id },
    data: {
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId:
        typeof session.payment_intent === "string" ? session.payment_intent : null,
    },
  });

  if (!session.url) {
    throw new PayLinkError("Stripe did not return a payment page.", 502);
  }
  return { url: session.url };
}

export type { Stripe };
