import { W9RequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolvePersonForCrewMember } from "@/lib/people/crew-person-link";
import { isEmailAccepted, sendEmail } from "@/lib/resend-client";
import type { Payee1099Row } from "@/lib/tax-1099";
import { buildW9RequestEmail, W9_FROM } from "@/lib/w9-request-email";
import { buildW9UploadUrl, makeW9RequestExpiresAt } from "@/lib/w9-requests";

/**
 * "Request every missing W-9" on 1099 prep. The plan is pure so the page can
 * show exactly who will be asked before anything is sent; the send reuses the
 * same request row, upload link, email and reminder cron as the one-at-a-time
 * requests (POST /api/people/[id]/w9-request, POST /api/vendors/[id]/w9-request).
 */

/**
 * Payee a W-9 request is made for. A request row names a person or a vendor;
 * "crew" is a crew member with no person yet, linked (or given a contact
 * record) at send time, the same way booking them onto a job does.
 */
export type W9Target =
  | { kind: "person"; id: string }
  | { kind: "vendor"; id: string }
  | { kind: "crew"; id: string };

/** Stable "<kind>:<id>" key for one payee, used to ask a single one. */
export function w9TargetKey(target: W9Target): string {
  return `${target.kind}:${target.id}`;
}

export interface BulkW9Recipient {
  target: W9Target;
  name: string;
  email: string;
}

export type BulkW9SkipReason = "no_email";

export interface BulkW9Skip {
  name: string;
  reason: BulkW9SkipReason;
}

export interface BulkW9Plan {
  recipients: BulkW9Recipient[];
  skipped: BulkW9Skip[];
}

const SKIP_LABELS: Record<BulkW9SkipReason, string> = {
  no_email: "No email on file",
};

export function bulkW9SkipLabel(reason: BulkW9SkipReason): string {
  return SKIP_LABELS[reason];
}

/**
 * Who "Request every missing W-9" asks: payees over the 1099 line, not a
 * corporation, with no W-9 on file and no open request. Anyone it cannot ask
 * is named with the reason instead of being dropped.
 */
export function planBulkW9Requests(rows: Payee1099Row[]): BulkW9Plan {
  const recipients: BulkW9Recipient[] = [];
  const skipped: BulkW9Skip[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!row.overThreshold || row.corporate || row.w9 !== "missing") continue;

    let target: W9Target;
    if (row.payeeType === "vendor") {
      target = { kind: "vendor", id: row.payeeId };
    } else if (row.personId) {
      target = { kind: "person", id: row.personId };
    } else {
      target = { kind: "crew", id: row.payeeId };
    }

    // Two crew records can share one person: ask them once. Unlinked crew
    // that turn out to be one person are caught at send time instead.
    const key = w9TargetKey(target);
    if (seen.has(key)) continue;
    seen.add(key);

    const email = row.email?.trim();
    if (!email) {
      skipped.push({ name: row.payeeName, reason: "no_email" });
      continue;
    }
    recipients.push({ target, name: row.payeeName, email });
  }

  return { recipients, skipped };
}

export type BulkW9SendOutcome =
  | "sent"
  | "already_requested"
  | "already_on_file"
  | "not_found"
  | "failed";

export interface BulkW9SendResult {
  name: string;
  outcome: BulkW9SendOutcome;
}

/**
 * Create and email one W-9 request. Unlike the single-payee routes this never
 * reuses an open request: finding one means someone asked since the page
 * loaded, so it is reported as already requested rather than emailed twice.
 */
export async function sendBulkW9Request(input: {
  tenantId: string;
  requestedBy: { id: string; name: string | null };
  recipient: BulkW9Recipient;
  origin: string;
  companyName: string;
}): Promise<BulkW9SendResult> {
  const { tenantId, recipient } = input;
  const { target } = recipient;
  const now = new Date();

  // A vendor's W-9 goes to its contact by name, as the single request does.
  let contactName: string | undefined;
  let targetWhere: { personId: string } | { vendorId: string };
  if (target.kind === "vendor") {
    const vendor = await prisma.vendor.findFirst({
      where: { id: target.id, tenantId },
      select: { contactName: true },
    });
    if (!vendor) return { name: recipient.name, outcome: "not_found" };
    contactName = vendor.contactName?.trim() || undefined;
    targetWhere = { vendorId: target.id };
  } else if (target.kind === "crew") {
    // Match the crew member to a contact by email or phone, or create one.
    const link = await resolvePersonForCrewMember(target.id, tenantId);
    if (!link) return { name: recipient.name, outcome: "not_found" };
    targetWhere = { personId: link.personId };
    // Linking can land on a person whose W-9 already came back through
    // another crew record: carry it over instead of asking twice.
    const received = await prisma.w9Request.findFirst({
      where: { tenantId, personId: link.personId, status: W9RequestStatus.RECEIVED },
      select: { id: true },
    });
    if (received) {
      await prisma.crewMember.updateMany({
        where: { id: target.id, tenantId },
        data: { w9OnFile: true },
      });
      return { name: recipient.name, outcome: "already_on_file" };
    }
  } else {
    const person = await prisma.person.findFirst({
      where: { id: target.id, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!person) return { name: recipient.name, outcome: "not_found" };
    targetWhere = { personId: target.id };
  }
  const open = await prisma.w9Request.findFirst({
    where: {
      tenantId,
      ...targetWhere,
      status: { in: [W9RequestStatus.REQUESTED, W9RequestStatus.VIEWED] },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
  });
  if (open) return { name: recipient.name, outcome: "already_requested" };

  const recipientName = contactName || recipient.name;
  const w9Request = await prisma.w9Request.create({
    data: {
      tenantId,
      ...targetWhere,
      status: W9RequestStatus.REQUESTED,
      recipientName,
      recipientEmail: recipient.email,
      requestedByUserId: input.requestedBy.id,
      requestedByName: input.requestedBy.name,
      expiresAt: makeW9RequestExpiresAt(now),
    },
  });

  const url = buildW9UploadUrl(input.origin, w9Request.token);
  const result = await sendEmail(
    {
      from: W9_FROM,
      to: recipient.email,
      ...buildW9RequestEmail({ recipientName, companyName: input.companyName, url }),
    },
    { route: "POST /api/finance/1099/w9-requests", ref: { kind: "w9Request", id: w9Request.id } },
  );
  const sent = isEmailAccepted(result);
  if (!sent) {
    // Reminders only follow a first email that went out (lib/w9-reminders.ts),
    // so an unsent request would read "W-9 requested" forever and block the
    // next bulk send. Remove it: the payee stays "missing" and can be asked again.
    await prisma.w9Request.delete({ where: { id: w9Request.id } });
    return { name: recipient.name, outcome: "failed" };
  }
  await prisma.w9Request.update({
    where: { id: w9Request.id },
    data: {
      lastEmailSentAt: new Date(),
      lastEmailRecipient: recipient.email,
      lastEmailProviderId: result.id,
      lastEmailError: result.error,
    },
  });
  return { name: recipient.name, outcome: "sent" };
}
