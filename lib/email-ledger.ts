/**
 * What happened to every email PE sent.
 *
 * sendEmail (lib/resend-client.ts) records one EmailSend row per message
 * Resend accepts. The Resend events webhook then moves that row forward:
 * delivered, delayed, bounced or complained, with opens and clicks counted
 * beside the status rather than replacing it. Before this, "sent" was the last
 * thing PE ever knew about an email, so a bounce and an unread message looked
 * the same.
 *
 * Every write here is best-effort. A ledger failure is logged and swallowed:
 * it must never turn an email that went out into an error for the sender.
 */
import { prisma } from "@/lib/prisma";
import { getTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

export interface EmailRef {
  /** What the email was about, e.g. "w9Request", "betaInvite". */
  kind: string;
  id: string;
}

/**
 * Domains that can never receive mail (RFC 2606 and RFC 6761). Demo and
 * example data use them on purpose; sending there only earns a bounce, and
 * bounces count against the sender's reputation with every mailbox provider.
 */
const RESERVED_TLDS = [".example", ".test", ".invalid", ".localhost"];
const RESERVED_DOMAINS = new Set(["example.com", "example.net", "example.org"]);

export function isUndeliverableAddress(address: string): boolean {
  const domain = address.trim().toLowerCase().split("@")[1] ?? "";
  if (!domain) return true;
  if (RESERVED_DOMAINS.has(domain)) return true;
  return RESERVED_TLDS.some((tld) => domain === tld.slice(1) || domain.endsWith(tld));
}

function firstRecipient(to: string | string[]): string {
  const one = Array.isArray(to) ? to[0] ?? "" : to;
  // "Name <a@b.c>" and "a@b.c" both reduce to the bare lowercase address.
  const match = one.match(/<([^>]+)>/);
  return (match ? match[1] : one).trim().toLowerCase();
}

export async function recordEmailSend(input: {
  providerId: string;
  route: string;
  to: string | string[];
  subject: string;
  ref?: EmailRef;
  /** Recipients counted toward the sender's monthly cap; 0 for platform mail. */
  recipientCount?: number;
}): Promise<void> {
  try {
    await prisma.emailSend.createMany({
      data: [
        {
          providerId: input.providerId,
          senderTenantId: getTenant()?.tenantId ?? null,
          route: input.route,
          toEmail: firstRecipient(input.to),
          recipientCount: input.recipientCount ?? 1,
          subject: input.subject.slice(0, 500),
          refKind: input.ref?.kind ?? null,
          refId: input.ref?.id ?? null,
        },
      ],
      // A second record of the same accepted message is a no-op, never a
      // thrown unique violation (which would also kill a pglite connection).
      skipDuplicates: true,
    });
  } catch (error) {
    logError({ route: input.route, ledger: "recordEmailSend" }, error);
  }
}

/** Forward-only rank. A late "delivered" must not erase a bounce. */
const RANK: Record<string, number> = {
  sent: 0,
  delayed: 1,
  delivered: 2,
  bounced: 3,
  complained: 3,
};

export type LedgerEventType =
  | "email.sent"
  | "email.delivered"
  | "email.delivery_delayed"
  | "email.bounced"
  | "email.complained"
  | "email.opened"
  | "email.clicked";

export function isLedgerEventType(type: string): type is LedgerEventType {
  return [
    "email.sent",
    "email.delivered",
    "email.delivery_delayed",
    "email.bounced",
    "email.complained",
    "email.opened",
    "email.clicked",
  ].includes(type);
}

const STATUS_FOR: Partial<Record<LedgerEventType, string>> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
};

export interface AppliedEmailEvent {
  route: string;
  tenantId: string | null;
  refKind: string | null;
  refId: string | null;
  status: string;
  /** The status before this event, so a caller can act on a transition once. */
  previousStatus: string;
  toEmail: string;
  subject: string;
  sentAt: Date;
  failReason: string | null;
}

/**
 * Apply one webhook event to its EmailSend row. Returns null when the event
 * is a retry already recorded, or the message is not one PE sent (the Resend
 * account is shared, so other apps' mail arrives here too).
 */
export async function applyEmailEvent(input: {
  eventId: string;
  providerId: string;
  type: LedgerEventType;
  at: Date;
  reason?: string | null;
}): Promise<AppliedEmailEvent | null> {
  const row = await prisma.emailSend.findUnique({
    where: { providerId: input.providerId },
  });
  if (!row) return null;

  const inserted = await prisma.emailEvent.createMany({
    data: [
      {
        id: input.eventId,
        providerId: input.providerId,
        type: input.type,
        occurredAt: input.at,
      },
    ],
    skipDuplicates: true,
  });
  if (inserted.count === 0) return null;

  const data: Record<string, unknown> = { lastEventAt: input.at };
  const next = STATUS_FOR[input.type];
  if (next && (RANK[next] ?? 0) > (RANK[row.status] ?? 0)) data.status = next;
  if (input.type === "email.delivered" && !row.deliveredAt) data.deliveredAt = input.at;
  if (input.type === "email.bounced") {
    data.bouncedAt = input.at;
    data.failReason = input.reason ?? "The mail server rejected it";
  }
  if (input.type === "email.complained") {
    data.complainedAt = input.at;
    data.failReason = "Recipient marked it as spam";
  }
  if (input.type === "email.opened") {
    data.openCount = { increment: 1 };
    if (!row.openedAt) data.openedAt = input.at;
  }
  if (input.type === "email.clicked") {
    data.clickCount = { increment: 1 };
    if (!row.clickedAt) data.clickedAt = input.at;
  }

  const updated = await prisma.emailSend.update({
    where: { providerId: input.providerId },
    data,
  });
  return {
    route: updated.route,
    tenantId: updated.senderTenantId,
    refKind: updated.refKind,
    refId: updated.refId,
    status: updated.status,
    previousStatus: row.status,
    toEmail: updated.toEmail,
    subject: updated.subject,
    sentAt: updated.sentAt,
    failReason: updated.failReason,
  };
}

/** Plain-words status for a person reading a page, never a raw enum. */
export function describeEmailSend(row: {
  status: string;
  openedAt: Date | null;
  clickedAt: Date | null;
  failReason: string | null;
}): string {
  if (row.status === "bounced") return `Bounced: ${row.failReason ?? "rejected"}`;
  if (row.status === "complained") return "Marked as spam";
  if (row.clickedAt) return "Opened and clicked";
  if (row.openedAt) return "Opened";
  if (row.status === "delivered") return "Delivered";
  if (row.status === "delayed") return "Delivery delayed";
  return "Sent";
}
