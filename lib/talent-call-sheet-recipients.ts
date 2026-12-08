/**
 * Talent call sheet recipient ledger: the talent-side mirror of
 * lib/call-sheet-recipients. One TalentCallSheetRecipient row per paid performer
 * a talent call sheet is sent to, each with its OWN token (never the shared
 * sheet link), a delivery state machine, and view/confirm tracking.
 *
 * Both the send route (which records delivery status) and the producer status
 * view (which reads who has and has not confirmed) go through this module, so
 * the recipient set is derived ONE way, in ONE place. Talent are always cast
 * members, so the email comes from the linked CastMember and the only soft link
 * is castMemberId. TalentCallSheet has no tenantId column, so tenantId is
 * sourced from the parent project.
 */
import type { Prisma, TalentCallSheetRecipient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateShareToken } from "@/lib/share-tokens";
// formatCallTime is channel-agnostic; reuse the crew helper rather than fork it.
export { formatCallTime } from "@/lib/call-sheet-recipients";

/** The relations needed to derive recipients from a talent call sheet. */
export const TALENT_RECIPIENT_SOURCE_INCLUDE = {
  talentCalls: {
    orderBy: { callTime: "asc" },
    include: { castMember: { select: { id: true, email: true, phone: true } } },
  },
  // TalentCallSheet has no tenantId of its own: the recipient ledger inherits it
  // from the parent project.
  // PE seam: donor Project.title is Project.name here (module 3).
  project: { select: { id: true, name: true, tenantId: true } },
} satisfies Prisma.TalentCallSheetInclude;

export type TalentCallSheetWithRecipientSources = Prisma.TalentCallSheetGetPayload<{
  include: typeof TALENT_RECIPIENT_SOURCE_INCLUDE;
}>;

export type DerivedTalentRecipient = {
  name: string;
  email: string;
  emailLower: string;
  personalCall: string | null;
  sourceLabel: string;
  phone: string | null;
  castMemberId: string | null;
};

/**
 * Derive the deduped recipient set from a talent call sheet's talent calls. A
 * talent row without a linked cast member email cannot be emailed and is
 * skipped (the caller reports the skipped count). Dedupe is by lower-cased
 * email; later entries override earlier ones, mirroring the crew derivation.
 */
export function deriveTalentRecipients(
  callSheet: TalentCallSheetWithRecipientSources,
): DerivedTalentRecipient[] {
  const buckets: DerivedTalentRecipient[] = [];

  for (const tc of callSheet.talentCalls) {
    const email = tc.castMember?.email;
    if (email) {
      buckets.push({
        name: tc.name,
        email,
        emailLower: email.toLowerCase(),
        // The talent call (when they are due, ready for HMU/wardrobe) is their
        // personal call. Falls back to the general call only if somehow blank.
        personalCall: tc.callTime || callSheet.generalCallTime,
        sourceLabel: tc.characterName || "Talent",
        phone: tc.castMember?.phone ?? null,
        castMemberId: tc.castMember?.id ?? null,
      });
    }
  }

  const map = new Map<string, DerivedTalentRecipient>();
  for (const r of buckets) map.set(r.emailLower, r);
  return Array.from(map.values());
}

/**
 * Idempotently sync TalentCallSheetRecipient rows for a talent call sheet and
 * return the current set. Upserts by (talentCallSheetId, emailLower): a new
 * recipient gets a fresh token; an existing recipient keeps their token (so
 * links already sent stay valid) but has their identity snapshot refreshed.
 * Rows are never deleted (distribution history is preserved), but a person
 * removed from the sheet has their row REVOKED (revokedAt set) so their
 * personalized link stops resolving and they drop out of the producer worklist;
 * re-adding un-revokes.
 */
export async function syncTalentCallSheetRecipients(
  callSheet: TalentCallSheetWithRecipientSources & { id: string },
): Promise<TalentCallSheetRecipient[]> {
  const derived = deriveTalentRecipients(callSheet);
  const tenantId = callSheet.project.tenantId;

  const rows: TalentCallSheetRecipient[] = [];
  for (const r of derived) {
    const row = await prisma.talentCallSheetRecipient.upsert({
      where: {
        // PE seam: the twin idempotency key is tenant-prefixed
        // (@@unique([tenantId, talentCallSheetId, emailLower])).
        tenantId_talentCallSheetId_emailLower: {
          tenantId,
          talentCallSheetId: callSheet.id,
          emailLower: r.emailLower,
        },
      },
      create: {
        tenantId,
        talentCallSheetId: callSheet.id,
        name: r.name,
        email: r.email,
        emailLower: r.emailLower,
        personalCall: r.personalCall,
        sourceLabel: r.sourceLabel,
        phone: r.phone,
        castMemberId: r.castMemberId,
        token: generateShareToken(),
      },
      update: {
        name: r.name,
        email: r.email,
        personalCall: r.personalCall,
        sourceLabel: r.sourceLabel,
        phone: r.phone,
        castMemberId: r.castMemberId,
        // Re-adding a previously removed talent un-revokes their link.
        revokedAt: null,
        // token is intentionally NOT updated: keep already-sent links valid.
      },
    });
    rows.push(row);
  }

  // Revoke rows for any talent no longer on the sheet so their personalized link
  // stops resolving and they drop out of the worklist. An empty derived set
  // means the sheet has zero recipients, so every prior row is now stale.
  const liveEmails = derived.map((r) => r.emailLower);
  await prisma.talentCallSheetRecipient.updateMany({
    where: {
      talentCallSheetId: callSheet.id,
      revokedAt: null,
      emailLower: { notIn: liveEmails.length > 0 ? liveEmails : ["__none__"] },
    },
    data: { revokedAt: new Date() },
  });

  return rows;
}
