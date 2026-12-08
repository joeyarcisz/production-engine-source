/**
 * Call sheet recipient ledger: the spine of per-person distribution and
 * view/confirm tracking. One CallSheetRecipient row per person a call sheet is
 * sent to, each with its OWN token (never the shared call-sheet link), a
 * delivery state machine, and view/confirm tracking.
 *
 * Both the send route (which records delivery status) and the producer status
 * view (which reads who has and has not confirmed) go through this module, so
 * the recipient set is derived ONE way, in ONE place. Behavior matches the
 * historical inline send-route logic exactly.
 */
import type { CallSheetRecipient, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateShareToken } from "@/lib/share-tokens";

/** Stored call times are "H:MM" (24h). Display as "7:00 AM". */
export function formatCallTime(time: string | null | undefined): string {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${m.toString().padStart(2, "0")} ${period}`;
}

/** The relations needed to derive recipients from a call sheet. */
export const CALL_SHEET_RECIPIENT_SOURCE_INCLUDE = {
  crewCalls: {
    orderBy: { callTime: "asc" },
    include: {
      crewMember: { select: { id: true, name: true, email: true, phone: true } },
    },
  },
  keyContacts: { orderBy: { sortOrder: "asc" } },
  castCalls: {
    orderBy: { sortOrder: "asc" },
    include: { castMember: { select: { id: true, email: true, phone: true } } },
  },
} satisfies Prisma.CallSheetInclude;

export type CallSheetWithRecipientSources = Prisma.CallSheetGetPayload<{
  include: typeof CALL_SHEET_RECIPIENT_SOURCE_INCLUDE;
}>;

export type DerivedRecipient = {
  name: string;
  email: string;
  emailLower: string;
  personalCall: string | null;
  sourceLabel: string;
  phone: string | null;
  crewMemberId: string | null;
  castMemberId: string | null;
};

/**
 * Derive the deduped recipient set from a call sheet's crew calls, key contacts,
 * and cast calls. Mirrors the historical send-route logic: later sources
 * (cast / contacts) override an earlier crew row for the same email so the more
 * specific call time wins. Rows without an email are skipped (they cannot be
 * emailed); the count of skipped rows is reported by the caller.
 */
export function deriveRecipients(
  callSheet: CallSheetWithRecipientSources,
): DerivedRecipient[] {
  const buckets: DerivedRecipient[] = [];

  for (const c of callSheet.crewCalls) {
    if (c.crewMember?.email) {
      buckets.push({
        name: c.name,
        email: c.crewMember.email,
        emailLower: c.crewMember.email.toLowerCase(),
        personalCall: c.callTime || callSheet.callTime,
        sourceLabel: "Crew",
        phone: c.crewMember.phone ?? null,
        crewMemberId: c.crewMember.id,
        castMemberId: null,
      });
    }
  }
  for (const kc of callSheet.keyContacts) {
    if (kc.email) {
      buckets.push({
        name: kc.name,
        email: kc.email,
        emailLower: kc.email.toLowerCase(),
        personalCall: callSheet.callTime,
        sourceLabel: kc.role,
        phone: kc.phone ?? null,
        crewMemberId: null,
        castMemberId: null,
      });
    }
  }
  for (const cc of callSheet.castCalls) {
    const email = cc.castMember?.email;
    if (email) {
      buckets.push({
        name: cc.actorName ?? cc.characterName ?? "Cast Member",
        email,
        emailLower: email.toLowerCase(),
        personalCall:
          cc.pickupTime || cc.hmuCall || cc.onSetCall || callSheet.callTime,
        sourceLabel: cc.characterName || "Cast",
        phone: cc.castMember?.phone ?? null,
        crewMemberId: null,
        castMemberId: cc.castMember?.id ?? null,
      });
    }
  }

  // Dedupe by lower-cased email; later entries override earlier ones.
  const map = new Map<string, DerivedRecipient>();
  for (const r of buckets) map.set(r.emailLower, r);
  return Array.from(map.values());
}

/**
 * Idempotently sync CallSheetRecipient rows for a call sheet and return the
 * current set of rows. Upserts by (callSheetId, emailLower): a new recipient
 * gets a fresh token; an existing recipient keeps their token (so links already
 * sent stay valid) but has their identity snapshot refreshed. Rows are never
 * deleted (distribution history is preserved), but a person removed from the
 * sheet has their row REVOKED (revokedAt set) so their personalized link stops
 * resolving and they drop out of the producer worklist; re-adding un-revokes.
 *
 * The unique constraint on (callSheetId, emailLower) makes this safe to call
 * repeatedly: re-sending a call sheet can never create a duplicate recipient.
 */
export async function syncCallSheetRecipients(
  callSheet: CallSheetWithRecipientSources & { id: string; tenantId: string },
): Promise<CallSheetRecipient[]> {
  const derived = deriveRecipients(callSheet);

  const rows: CallSheetRecipient[] = [];
  for (const r of derived) {
    const row = await prisma.callSheetRecipient.upsert({
      where: {
        // PE seam: the twin idempotency key is tenant-prefixed
        // (@@unique([tenantId, callSheetId, emailLower])).
        tenantId_callSheetId_emailLower: {
          tenantId: callSheet.tenantId,
          callSheetId: callSheet.id,
          emailLower: r.emailLower,
        },
      },
      create: {
        tenantId: callSheet.tenantId,
        callSheetId: callSheet.id,
        name: r.name,
        email: r.email,
        emailLower: r.emailLower,
        personalCall: r.personalCall,
        sourceLabel: r.sourceLabel,
        phone: r.phone,
        crewMemberId: r.crewMemberId,
        castMemberId: r.castMemberId,
        token: generateShareToken(),
      },
      update: {
        name: r.name,
        email: r.email,
        personalCall: r.personalCall,
        sourceLabel: r.sourceLabel,
        phone: r.phone,
        crewMemberId: r.crewMemberId,
        castMemberId: r.castMemberId,
        // Re-adding a previously removed person un-revokes their link.
        revokedAt: null,
        // token is intentionally NOT updated: keep already-sent links valid.
      },
    });
    rows.push(row);
  }

  // Revoke rows for anyone no longer on the sheet so their personalized link
  // stops resolving and they drop out of the worklist. An empty derived set
  // means the sheet has zero recipients, so every prior row is now stale.
  const liveEmails = derived.map((r) => r.emailLower);
  await prisma.callSheetRecipient.updateMany({
    where: {
      callSheetId: callSheet.id,
      revokedAt: null,
      emailLower: { notIn: liveEmails.length > 0 ? liveEmails : ["__none__"] },
    },
    data: { revokedAt: new Date() },
  });

  return rows;
}
