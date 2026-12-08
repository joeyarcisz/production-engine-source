/**
 * Document share decisions, kept pure so the send path is testable without a
 * database or a live request.
 *
 * CLONE-NOTE (module 10): the donor
 * (gearedlikeamachine app/api/documents/[id]/share/route.ts:137-148) sends the
 * email with Resend and, in the SAME update, moves a DRAFT document to SENT.
 * The clone dropped outbound tenant email because per-tenant sender
 * configuration did not exist yet, and dropped the status transition with it.
 * That left every non-invoice document stuck in DRAFT, which
 * getPublicDocumentAccess rejects, so /d/[token] 404'd for every recipient.
 * The transition was restored then; delivery stayed parked.
 *
 * Per-tenant sender configuration exists now. `TenantConfig.resendSenderEmail`
 * and `TenantConfig.bccEmail` are the workspace's own mail identity, with the
 * platform address as the fallback, and roughly twenty routes already send
 * through them: estimates to clients, treatments, equipment lists, call sheets
 * to crew and talent. Sending an agreement for signature was the one external
 * thing the product would not do, on the strength of a reason that had stopped
 * being true. So it sends.
 *
 * Two things stay exactly as they were. The DRAFT -> SENT transition is still
 * NOT gated on the email, because a producer who shares by copying the link
 * needs a live link whether or not mail went out. And the response still
 * carries a `delivery` object that says what really happened, which is what
 * documentShareResultMessage() reads before it claims anything.
 */

export const DOCUMENT_SHARE_PARKED_MESSAGE =
  "Email delivery is parked; copy the secure link to share it.";

export type DocumentShareSubject = {
  status: string;
  isExternal: boolean;
  recipientEmail: string | null;
  /**
   * Labels of the required fields the producer owns and left blank, as
   * producerMissingFieldList renders them. The signer sees those fields
   * read-only and cannot fill them, so the link must not go out without them.
   */
  missingProducerFields?: string;
};

export type DocumentSharePlan =
  | { ok: false; httpStatus: number; error: string }
  | {
      ok: true;
      recipientEmail: string;
      nextStatus: string;
      transitionedToSent: boolean;
    };

const UNSHAREABLE_STATUSES = new Set(["CANCELLED", "EXPIRED"]);

/** Donor parity: gate, resolve the recipient, then decide DRAFT -> SENT. */
export function planDocumentShare(
  subject: DocumentShareSubject,
): DocumentSharePlan {
  if (!subject.isExternal) {
    return {
      ok: false,
      httpStatus: 400,
      error: "Internal documents cannot be shared publicly",
    };
  }
  if (UNSHAREABLE_STATUSES.has(subject.status)) {
    return {
      ok: false,
      httpStatus: 409,
      error: "Cancelled or expired documents cannot be shared",
    };
  }
  if (subject.missingProducerFields) {
    return {
      ok: false,
      httpStatus: 400,
      error: `Fill in ${subject.missingProducerFields} before sharing. The signer sees these as required but cannot enter them.`,
    };
  }
  const recipientEmail = subject.recipientEmail?.trim() || "";
  if (!recipientEmail) {
    return {
      ok: false,
      httpStatus: 400,
      error: "Add a recipient email before sharing this document.",
    };
  }
  const transitionedToSent = subject.status === "DRAFT";
  return {
    ok: true,
    recipientEmail,
    nextStatus: transitionedToSent ? "SENT" : subject.status,
    transitionedToSent,
  };
}

export type DocumentShareDelivery = {
  requested: boolean;
  sent: boolean;
  mode: "live" | "dry-run";
  message: string;
};

/** The one honest delivery shape, matching the library share route. */
export function parkedDocumentDelivery(): DocumentShareDelivery {
  return {
    requested: true,
    sent: false,
    mode: "dry-run",
    message: DOCUMENT_SHARE_PARKED_MESSAGE,
  };
}

/**
 * What actually happened, in the one shape every share caller reads.
 *
 * `deliveryState` is the only input, because it is the only thing that knows.
 * `unavailable` is the old parked case and keeps the old words: there is no
 * mail backend, and copying the link is still the way through. Everything else
 * is a real attempt that failed, and says so, because a producer who thinks a
 * signer was emailed does not follow up.
 */
export function documentShareDelivery(result: {
  deliveryState: "accepted" | "unavailable" | "rejected" | "unconfirmed" | "failed";
  error?: string | null;
}): DocumentShareDelivery {
  if (result.deliveryState === "accepted") {
    return { requested: true, sent: true, mode: "live", message: "" };
  }
  if (result.deliveryState === "unavailable") {
    return parkedDocumentDelivery();
  }
  return {
    requested: true,
    sent: false,
    mode: "live",
    message:
      "The email did not go out. The link is live, so it can be copied and sent by hand.",
  };
}

/**
 * The mail a recipient opens.
 *
 * Pure, so the wording is testable without a mail backend. The token appears
 * once, inside the link, and the subject has its line breaks removed: a
 * document title is workspace-authored and a bare CR or LF in a header is how
 * a second header gets injected.
 */
export function documentShareEmail(input: {
  companyName: string;
  documentTitle: string;
  recipientName?: string | null;
  url: string;
  /**
   * Whether the template actually asks the recipient for a signature.
   *
   * Defaults to false because the only caller that can be sure is the one
   * that loaded the template. Every document was previously told to "review
   * and sign", so a client opening an invoice read an instruction to sign it
   * and then found a page saying no signature is required.
   */
  requiresSignature?: boolean;
}): { subject: string; html: string; text: string } {
  const title = input.documentTitle.trim() || "a document";
  const greeting = input.recipientName?.trim()
    ? `Hi ${escapeHtml(input.recipientName.trim().split(" ")[0])},`
    : "Hi,";
  const subject = `${title} from ${input.companyName}`
    .replace(/[\r\n]+/g, " ")
    .slice(0, 200);
  const ask = input.requiresSignature ? "to review and sign" : "to review";
  const text = [
    greeting.replace(/&#39;/g, "'"),
    "",
    `${input.companyName} sent you ${title} ${ask}.`,
    "",
    input.url,
    "",
    "The link is unique to you. Please do not forward it.",
    "",
    input.companyName,
  ].join("\n");
  const html = `
    <div style="font-family: -apple-system, Segoe UI, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.6; color: #111;">
      <p>${greeting}</p>
      <p>${escapeHtml(input.companyName)} sent you ${escapeHtml(title)} ${ask}.</p>
      <p><a href="${escapeHtml(input.url)}">Open the document</a></p>
      <p style="color: #666; font-size: 13px;">The link is unique to you. Please do not forward it.</p>
      <p style="color: #999; font-size: 12px;">${escapeHtml(input.companyName)}</p>
    </div>
  `.trim();
  return { subject, html, text };
}

/** A workspace types the title and the recipient name; neither is markup. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Single source of truth for what the producer is told after a share.
 *
 * Every UI that calls POST /api/documents/[id]/share must use this, and
 * `scripts/check-document-send-honesty.mjs` enforces that. It is the only way
 * a caller can report success without first reading `delivery.sent`, which is
 * exactly the bug this replaces: the old copy said "Email accepted for ..."
 * while the API had returned `sent: false` and no mail backend existed.
 */
export function documentShareResultMessage(
  data: unknown,
  fallbackEmail?: string | null,
): string {
  const payload = (data && typeof data === "object" ? data : {}) as {
    to?: unknown;
    transitionedToSent?: unknown;
    requiresSignature?: unknown;
    delivery?: { sent?: unknown; message?: unknown } | null;
  };
  const to =
    (typeof payload.to === "string" && payload.to) || fallbackEmail || "the recipient";
  const delivered = payload.delivery?.sent === true;
  if (delivered) return `Email sent to ${to}.`;

  const parked =
    typeof payload.delivery?.message === "string" && payload.delivery.message
      ? payload.delivery.message
      : DOCUMENT_SHARE_PARKED_MESSAGE;
  // "Signing link" only when the template asks for a signature. The producer
  // sharing an invoice was told a signing link was live for a document their
  // client cannot sign.
  const link = payload.requiresSignature === true ? "signing link" : "client link";
  const lead =
    payload.transitionedToSent === true
      ? `Marked as sent for ${to}. The ${link} is now live.`
      : `The ${link} is live for ${to}.`;
  return `${lead} No email went out: ${parked.charAt(0).toLowerCase()}${parked.slice(1)}`;
}
