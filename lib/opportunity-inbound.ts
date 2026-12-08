import { createHmac, timingSafeEqual } from "crypto";
import { logWarn } from "@/lib/logger";

/**
 * When a prospect replies, the reply lands on the opportunity.
 *
 * `OpportunityMessage` already carries `inboundReplyToken`, `messageIdHeader`,
 * `inReplyToHeader`, a `direction` column, and an index on
 * `(tenantId, inboundReplyToken, createdAt)`. lib/people/detail-loader.ts
 * already renders a message differently when its direction is "inbound".
 * Nothing could write one: no reply-to address was ever set, no webhook
 * existed, and the live table held one outbound row and no inbound rows. The
 * producer saw their own outreach and never the answer.
 *
 * ── Two changes from the donor ──
 *
 * 1. The token is minted entropy, not an HMAC of the opportunity id.
 *
 *    The donor signs the opportunity id and truncates the MAC to 16
 *    characters, which makes the token deterministic: the same opportunity has
 *    the same reply address forever, so one leaked address is permanent, and
 *    recovering the opportunity means checking a candidate id against the
 *    token. PE already has a convention for this exact job. A public token is
 *    32 bytes of entropy from lib/tokens.ts, it is stored on the row, and the
 *    row is what resolves the tenant (schema.prisma ApprovalToken, and
 *    lib/public-tokens.ts). Following it costs nothing, removes the
 *    INBOUND_HMAC_SECRET dependency, and makes the lookup a direct read.
 *
 * 2. Signature verification fails CLOSED.
 *
 *    The donor returns true when RESEND_WEBHOOK_SIGNING_SECRET is absent, with
 *    a warning, so local development is not blocked. In a single-company tree
 *    that is a convenience. Here it would be an unauthenticated write path
 *    into a customer's sales history: anyone who found the endpoint could post
 *    a payload and put words in a prospect's mouth on somebody's opportunity.
 *    An unset secret means the webhook rejects. The cost is that inbound does
 *    not work until the secret is set, which is the correct trade and is
 *    visible immediately rather than silently.
 */

/** Resend signs with Svix. Five minutes is Svix's own recommended tolerance. */
const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * The domain Resend forwards inbound mail from, per deployment.
 *
 * Absent, no reply-to address is built and outbound mail keeps whatever
 * reply-to the workspace configured. The feature is inert rather than broken.
 */
export function inboundEmailDomain(): string | null {
  const domain = process.env.PE_INBOUND_EMAIL_DOMAIN?.trim();
  return domain ? domain.replace(/^@/, "").toLowerCase() : null;
}

/**
 * `opp+<token>@<inbound domain>`.
 *
 * The plus-address is what carries the token through a reply: a mail client
 * quotes the To/From it received, and Resend hands back the address the mail
 * arrived at.
 */
export function buildInboundReplyAddress(token: string): string | null {
  const domain = inboundEmailDomain();
  if (!domain) return null;
  if (!isInboundReplyToken(token)) return null;
  return `opp+${token}@${domain}`;
}

/** The shape lib/tokens.ts generatePublicToken() produces. */
const TOKEN_RE = /^[a-f0-9]{64}$/;

export function isInboundReplyToken(value: string): boolean {
  return TOKEN_RE.test(value);
}

/**
 * Pull the token back out of whatever address the webhook reports.
 *
 * Checked against the shape before it reaches the database, so a malformed
 * local part never becomes a query. The domain is not checked here: the
 * signature is what establishes the payload is ours, and a token that does not
 * match a stored row goes nowhere regardless of the domain it arrived on.
 */
export function readInboundReplyToken(address: string): string | null {
  const local = address.trim().toLowerCase().split("@")[0] ?? "";
  const match = /^opp\+([a-f0-9]{64})$/.exec(local);
  return match ? match[1] : null;
}

/**
 * Every address a webhook payload offers, in the order worth trying.
 *
 * Resend reports the delivery address on `to`, but a reply that was CC'd, or
 * forwarded, can carry it elsewhere. Reading all of them costs nothing and the
 * token still has to match a stored row.
 */
export function candidateInboundTokens(payload: {
  to?: unknown;
  cc?: unknown;
}): string[] {
  const addresses: string[] = [];
  for (const field of [payload.to, payload.cc]) {
    if (typeof field === "string") addresses.push(field);
    else if (Array.isArray(field)) {
      for (const entry of field) {
        if (typeof entry === "string") addresses.push(entry);
        else if (entry && typeof entry === "object") {
          const address = (entry as { address?: unknown }).address;
          if (typeof address === "string") addresses.push(address);
        }
      }
    }
  }
  const tokens: string[] = [];
  for (const address of addresses) {
    // A single header can hold several addresses.
    for (const part of address.split(",")) {
      const bare = part.trim().replace(/^.*<|>.*$/g, "");
      const token = readInboundReplyToken(bare);
      if (token && !tokens.includes(token)) tokens.push(token);
    }
  }
  return tokens;
}

export interface SvixSignatureInput {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  rawBody: string;
  secret: string | undefined;
  now?: number;
}

export type SignatureVerdict =
  | { ok: true }
  | { ok: false; reason: "no_secret" | "missing_headers" | "stale" | "mismatch" };

/**
 * Verify a Resend (Svix) webhook signature.
 *
 * The signed payload is `<id>.<timestamp>.<body>`, the secret is base64 after
 * a `whsec_` prefix, and the signature header holds space-separated
 * `v1,<base64>` entries of which any may match.
 *
 * Returns a reason rather than a bare false so the route can log which check
 * failed without the caller re-deriving it. There is no branch that returns ok
 * without a secret; see the note at the top of this file.
 */
export function verifyResendSignature(input: SvixSignatureInput): SignatureVerdict {
  if (!input.secret) return { ok: false, reason: "no_secret" };
  if (!input.id || !input.timestamp || !input.signature) {
    return { ok: false, reason: "missing_headers" };
  }

  const seconds = Number.parseInt(input.timestamp, 10);
  if (!Number.isFinite(seconds)) return { ok: false, reason: "stale" };
  const now = input.now ?? Date.now();
  // Both directions: a replayed old delivery and a forged future timestamp are
  // the same problem.
  if (Math.abs(now - seconds * 1000) > TIMESTAMP_TOLERANCE_MS) {
    return { ok: false, reason: "stale" };
  }

  const key = Buffer.from(input.secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key)
    .update(`${input.id}.${input.timestamp}.${input.rawBody}`)
    .digest();

  for (const entry of input.signature.split(" ")) {
    const [version, value] = entry.split(",");
    if (version !== "v1" || !value) continue;
    let candidate: Buffer;
    try {
      candidate = Buffer.from(value, "base64");
    } catch {
      continue;
    }
    if (candidate.length !== expected.length) continue;
    if (timingSafeEqual(candidate, expected)) return { ok: true };
  }
  return { ok: false, reason: "mismatch" };
}

export type SignatureRejection = Extract<SignatureVerdict, { ok: false }>["reason"];

/** Log line for a rejected delivery, so a misconfiguration is findable. */
export function signatureRejectionMessage(reason: SignatureRejection): string {
  switch (reason) {
    case "no_secret":
      return "RESEND_WEBHOOK_SIGNING_SECRET is not set, so inbound replies are refused";
    case "missing_headers":
      return "Delivery carried no svix signature headers";
    case "stale":
      return "Delivery timestamp is outside the replay window";
    default:
      return "Delivery signature did not match";
  }
}

/** Plain-text body from whichever field the payload used. */
export function readInboundText(payload: {
  text?: unknown;
  html?: unknown;
}): string {
  if (typeof payload.text === "string" && payload.text.trim()) {
    return payload.text;
  }
  if (typeof payload.html === "string" && payload.html.trim()) {
    // Not a parser and not claimed to be one. The HTML is never rendered: it
    // is stored as text and shown as text, so this only needs to leave
    // something a producer can read.
    return payload.html
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return "";
}

/**
 * Cap what one delivery can store.
 *
 * A reply quoting a long thread is normal; a multi-megabyte body is not, and
 * the column is unbounded text. Truncation is marked so a producer knows the
 * message continued rather than assuming the prospect stopped there.
 */
const MAX_BODY = 100_000;

export function boundInboundText(text: string): string {
  if (text.length <= MAX_BODY) return text;
  return `${text.slice(0, MAX_BODY)}\n\n[Truncated: the reply was longer than this workspace stores.]`;
}
