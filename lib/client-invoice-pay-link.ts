/**
 * Whether a client may pay an invoice through its public link, decided once.
 *
 * Three surfaces ask: the page that renders the link, the route that opens a
 * Stripe Checkout Session from it, and the producer's control that mints the
 * link in the first place. If the page and the route disagree, a client sees a
 * Pay button that errors, or worse, pays an invoice that was revoked ten
 * minutes ago. So the rules live here, as one pure function over the row.
 *
 * This module has NO imports for the same reason lib/estimate-line-math.ts has
 * none: it is money logic shared by a server route and a rendered page, and
 * anything pulled in here (Prisma, Stripe, route helpers) is a reason for
 * someone to write a second copy rather than import this one.
 *
 * The refusals are ordered by what the client should be told. "You already
 * paid" outranks "this link expired", because a settled invoice whose link
 * lapsed should read as settled, not as broken. "Revoked" outranks both,
 * because the producer's decision to pull a link is the newest fact about it.
 */

/** The invoice columns the decision reads. */
export interface PayLinkInvoiceFacts {
  status: "draft" | "sent" | "paid" | "void" | "overdue";
  totalCents: number;
  /** Sum of receipts net of reversals, from summarizeInvoicePayments. */
  paidCents: number;
  payToken: string | null;
  payTokenExpiresAt: Date | null;
  payTokenRevokedAt: Date | null;
}

export type PayLinkRefusal =
  | "no_link"
  | "revoked"
  | "settled"
  | "voided"
  | "not_issued"
  | "expired"
  | "account_not_ready";

export type PayLinkDecision =
  | { payable: true; amountDueCents: number }
  | { payable: false; reason: PayLinkRefusal; clientMessage: string };

/**
 * Client-facing wording for every refusal.
 *
 * Deliberately vague about the workspace's internal state. A client who
 * follows a stale link is told the link is not usable and to contact the
 * production company; they are never told that the company has not finished
 * connecting a Stripe account, which is the company's business and reads as
 * disarray to the person about to hand over money.
 */
const CLIENT_MESSAGES: Record<PayLinkRefusal, string> = {
  no_link: "This payment link is not active. Contact your producer for a current link.",
  revoked: "This payment link has been withdrawn. Contact your producer for a current link.",
  settled: "This invoice is already paid in full. Nothing further is due.",
  voided: "This invoice has been cancelled. Contact your producer if that is unexpected.",
  not_issued:
    "This invoice is not ready for payment yet. Contact your producer for a current link.",
  expired: "This payment link has expired. Contact your producer for a current link.",
  account_not_ready:
    "Online payment is temporarily unavailable for this invoice. Contact your producer to arrange payment.",
};

/** What the client still owes, floored at zero. */
export function amountDueCents(invoice: Pick<PayLinkInvoiceFacts, "totalCents" | "paidCents">): number {
  return Math.max(0, invoice.totalCents - invoice.paidCents);
}

/**
 * The whole decision.
 *
 * `accountReady` comes from lib/billing/connect-status.ts and is passed in
 * rather than read here, so this stays pure and so the caller cannot forget
 * to consider it: it is a required argument, not an optional check.
 */
export function decidePayLink(
  invoice: PayLinkInvoiceFacts,
  accountReady: boolean,
  now: Date = new Date(),
): PayLinkDecision {
  const refuse = (reason: PayLinkRefusal): PayLinkDecision => ({
    payable: false,
    reason,
    clientMessage: CLIENT_MESSAGES[reason],
  });

  if (!invoice.payToken) return refuse("no_link");
  if (invoice.payTokenRevokedAt) return refuse("revoked");

  // Settled before expired: an invoice paid in full is finished, and telling
  // that client their link expired invites a second payment attempt.
  const due = amountDueCents(invoice);
  if (invoice.status === "paid" || due <= 0) return refuse("settled");
  if (invoice.status === "void") return refuse("voided");

  // `recordClientInvoicePayment` refuses a draft outright, so a draft link
  // would take the client's card and then fail to file the money.
  if (invoice.status === "draft") return refuse("not_issued");

  if (invoice.payTokenExpiresAt && invoice.payTokenExpiresAt.getTime() <= now.getTime()) {
    return refuse("expired");
  }

  if (!accountReady) return refuse("account_not_ready");

  return { payable: true, amountDueCents: due };
}

/**
 * May a producer mint a link for this invoice at all?
 *
 * Separate from `decidePayLink` because it answers a different question at a
 * different moment: minting happens before a token exists, so the token
 * clauses above cannot apply. Sharing one function would mean every mint
 * checking a token it is about to create.
 */
export type MintRefusal = "not_issued" | "voided" | "settled";

export function canMintPayLink(
  invoice: Pick<PayLinkInvoiceFacts, "status" | "totalCents" | "paidCents">,
): { ok: true } | { ok: false; reason: MintRefusal; message: string } {
  if (invoice.status === "void") {
    return { ok: false, reason: "voided", message: "A void invoice cannot take a payment." };
  }
  if (invoice.status === "draft") {
    return {
      ok: false,
      reason: "not_issued",
      message: "Issue the invoice before sending a pay link. A draft cannot receive a payment.",
    };
  }
  if (invoice.status === "paid" || amountDueCents(invoice) <= 0) {
    return { ok: false, reason: "settled", message: "This invoice is already paid in full." };
  }
  return { ok: true };
}

/** A pay link stays open until the invoice is paid or the link is revoked. */
export function payLinkDefaultExpiry(): Date | null {
  return null;
}

/** Public URL for an invoice pay link. */
export function payLinkUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/invoice/${token}`;
}
