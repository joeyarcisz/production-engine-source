/**
 * Resend delivery events, and what they may change.
 *
 * `CallSheetRecipient` and `TalentCallSheetRecipient` both carry `emailStatus`,
 * `emailProviderId`, `emailDeliveredAt` and `emailError`, and both index
 * `emailProviderId` under a comment that says "for delivery-webhook
 * correlation". There was no webhook. The send route's own comment says
 * "Webhook events later upgrade `sent` to `delivered`", and nothing ever did.
 *
 * What that cost on a shoot day: the producer-facing worklist in
 * components/admin/production/CallSheetRecipientStatus.tsx groups a recipient
 * as "not delivered" when their status is `bounced`, `complained` or `failed`.
 * Only `failed` could ever be set, and `failed` means Resend refused the
 * request outright. A real bounce, where the mail server accepted the message
 * and then rejected it, left the recipient sitting in "sent, not opened"
 * beside everyone who simply had not looked yet. The one person who never got
 * the call sheet was indistinguishable from the twelve who had not read it,
 * and the difference shows up at crew call.
 *
 * ── Opens and clicks are deliberately dropped ──
 *
 * PE's `firstViewedAt` / `viewCount` come from an actual request for the call
 * sheet page: a person opened it. An email open is a tracking pixel, and Apple
 * Mail Privacy Protection fetches those for every recipient whether or not
 * anyone looked. Mapping opens onto views would replace a signal that is true
 * with one that is not, for every recipient at once.
 *
 * ── A delay is not a failure ──
 *
 * `email.delivery_delayed` means the receiving server asked Resend to try
 * again. Marking it as undelivered would put a crew member in the red panel
 * ten minutes before their call sheet arrives.
 */

/** The statuses the schema's CallSheetRecipientDeliveryStatus enum allows. */
export type DeliveryStatus =
  | "pending"
  | "sent"
  | "delivered"
  | "bounced"
  | "complained"
  | "failed";

/**
 * Statuses that mean the message did not arrive. Once a row is one of these,
 * nothing moves it back: a later `email.delivered` for the same id would
 * otherwise erase a bounce the producer needs to act on.
 */
const TERMINAL_FAILURES = new Set<DeliveryStatus>([
  "bounced",
  "complained",
  "failed",
]);

/** Forward-only ranking for the success path. Webhooks arrive out of order. */
const PROGRESS: Record<string, number> = {
  pending: 0,
  sent: 1,
  delivered: 2,
};

export interface DeliveryEvent {
  /** The provider's own message id, correlating to `emailProviderId`. */
  emailId: string;
  status: DeliveryStatus | null;
  /** When the provider says it happened. Null falls back to arrival time. */
  at: Date | null;
  /** The raw type, for logging a delivery we understood but chose to ignore. */
  type: string;
}

/**
 * Resend email ids are UUIDs. Shape-checked before any query, the same rule
 * lib/public-tokens.ts applies to its own tokens: never probe with garbage.
 */
const EMAIL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isProviderMessageId(value: unknown): value is string {
  return typeof value === "string" && EMAIL_ID.test(value);
}

/** Event type to the status it means, or null for one we record nothing for. */
function statusFor(type: string): DeliveryStatus | null {
  if (type === "email.sent") return "sent";
  if (type === "email.delivered") return "delivered";
  if (type === "email.bounced") return "bounced";
  if (type === "email.complained") return "complained";
  // email.delivery_delayed, email.opened, email.clicked, email.failed_*: see
  // the module comment. Nothing here is a silent drop; the route logs them.
  return null;
}

function readDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Read one webhook body. Returns null when there is no email id to correlate
 * on, because a delivery event about a message we cannot find is not an error,
 * it is mail PE did not send.
 */
export function parseDeliveryEvent(payload: unknown): DeliveryEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const type = typeof body.type === "string" ? body.type : "";
  if (!type) return null;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const emailId = data.email_id;
  if (!isProviderMessageId(emailId)) return null;
  return {
    emailId,
    status: statusFor(type),
    at: readDate(body.created_at) ?? readDate(data.created_at),
    type,
  };
}

/**
 * The status a row should move to, or null to leave it alone.
 *
 * Out-of-order delivery is normal, so this is a lattice rather than a
 * sequence: a failure beats anything, and otherwise a row only moves forward.
 */
export function nextDeliveryStatus(
  current: string,
  incoming: DeliveryStatus,
): DeliveryStatus | null {
  if (current === incoming) return null;
  if (TERMINAL_FAILURES.has(current as DeliveryStatus)) return null;
  if (TERMINAL_FAILURES.has(incoming)) return incoming;
  const from = PROGRESS[current] ?? 0;
  const to = PROGRESS[incoming] ?? 0;
  return to > from ? incoming : null;
}

/** A bounce reason worth showing the producer, bounded and plain. */
export function readBounceReason(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const data = ((payload as Record<string, unknown>).data ?? {}) as Record<
    string,
    unknown
  >;
  const bounce = (data.bounce ?? {}) as Record<string, unknown>;
  const message =
    (typeof bounce.message === "string" && bounce.message) ||
    (typeof bounce.subType === "string" && bounce.subType) ||
    (typeof bounce.type === "string" && bounce.type) ||
    null;
  if (!message) return null;
  return message.trim().slice(0, 500) || null;
}
