/**
 * Crew start packet (Timecards/Crew PR): one private link per ProjectCrew
 * line where a crew member sees three items and completes them: the deal
 * memo's status (with a link to the existing signer page), the W-9's status
 * (with a link to the existing upload page), and a contact details form
 * saved on the roster line. Same shape as lib/timecard-signoff.ts.
 */
import { z } from "zod";
import { prisma } from "./prisma";
import { getPublicDocumentAccess } from "./public-document-access";
import { requireTenant } from "./tenant-context";
import { generatePublicToken } from "./tokens";

export function buildCrewStartPacketUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/start/${token}`;
}

/** The crew line's link, created on first ask. Idempotent under a race. */
export async function getOrCreateCrewStartPacketLink(projectId: string, projectCrewId: string) {
  const { tenantId } = requireTenant();
  return prisma.crewStartPacketLink.upsert({
    where: { tenantId_projectCrewId: { tenantId, projectCrewId } },
    create: { tenantId, projectId, projectCrewId, token: generatePublicToken() },
    update: {},
    select: { id: true, token: true, createdAt: true },
  });
}

/**
 * Kills the crew line's link: the old URL stops resolving at once. Deleting
 * the row, not flagging it, matches what removing the crew line already does
 * (the link cascades), and the next "Copy packet link" mints a fresh token,
 * so a revoked URL can never come back to life. Returns whether a link existed.
 */
export async function revokeCrewStartPacketLink(projectCrewId: string): Promise<boolean> {
  const { tenantId } = requireTenant();
  const { count } = await prisma.crewStartPacketLink.deleteMany({ where: { tenantId, projectCrewId } });
  return count > 0;
}

const trimmedOptional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

/**
 * The contact form. Every field is optional on its own, but the caller must
 * supply at least a phone or an emergency contact name; a blank submit would
 * otherwise silently wipe a phone/address a producer already has on file.
 */
export const CrewStartPacketContactSchema = z
  .object({
    phone: trimmedOptional(40),
    mailingStreet: trimmedOptional(200),
    mailingCity: trimmedOptional(120),
    mailingState: trimmedOptional(60),
    mailingZip: trimmedOptional(20),
    emergencyContactName: trimmedOptional(120),
    emergencyContactPhone: trimmedOptional(40),
  })
  .refine((data) => Boolean(data.phone || data.emergencyContactName), {
    message: "Add a phone number or an emergency contact so your producer can reach you.",
  });
export type CrewStartPacketContact = z.infer<typeof CrewStartPacketContactSchema>;

/**
 * Saves the contact form on the crew line it belongs to. Scoped by both
 * projectId and projectCrewId, same as applySignoffAction, so a link can
 * never write another crew line's or another job's row.
 */
export async function saveCrewStartPacketContact(
  link: { projectId: string; projectCrewId: string },
  data: CrewStartPacketContact,
): Promise<{ ok: true } | { ok: false; status: 404; error: string }> {
  // A closed or deleted job's link is shut: the update matches nothing and
  // the caller answers 404, so nothing is saved.
  const done = await prisma.projectCrew.updateMany({
    where: { id: link.projectCrewId, projectId: link.projectId, project: { deletedAt: null } },
    data: {
      contactPhone: data.phone ?? undefined,
      mailingStreet: data.mailingStreet ?? undefined,
      mailingCity: data.mailingCity ?? undefined,
      mailingState: data.mailingState ?? undefined,
      mailingZip: data.mailingZip ?? undefined,
      emergencyContactName: data.emergencyContactName ?? undefined,
      emergencyContactPhone: data.emergencyContactPhone ?? undefined,
      contactSubmittedAt: new Date(),
    },
  });
  if (done.count === 0) return { ok: false, status: 404, error: "That crew line is not on this link." };
  return { ok: true };
}

export type DealMemoStatus = "signed" | "to_sign" | "not_ready";
export type W9Status = "on_file" | "requested" | "not_requested";

export interface CrewStartPacketStatus {
  dealMemo: DealMemoStatus;
  w9: W9Status;
  contact: "done" | "missing";
  doneCount: number;
  total: number;
}

/**
 * The latest deal memo on a crew line, with what the public signer route
 * needs to decide whether it will serve it. Both the status and the link
 * read from this so they cannot disagree: a DRAFT memo is refused by
 * /d/[token] (getPublicDocumentAccess), so it must read as not ready here
 * rather than offer a "Review and sign" link that 404s.
 */
const LATEST_DEAL_MEMO = {
  where: { template: { slug: "crew-deal-memo" } },
  select: { status: true, expiresAt: true, token: true, template: { select: { isExternal: true } } },
  orderBy: { createdAt: "desc" as const },
  take: 1,
};

function isDealMemoSignable(memo: { status: string; expiresAt: Date | null; template: { isExternal: boolean } }) {
  return getPublicDocumentAccess(memo, "sign").allowed;
}

/**
 * Per-line status for all three items. Reads only, on the scoped client, so
 * the caller must already be inside withTenant/requireTenant for this line's
 * tenant (same convention as timecardProgressByProject).
 */
export async function getCrewStartPacketStatus(projectCrewId: string): Promise<CrewStartPacketStatus> {
  const line = await prisma.projectCrew.findFirst({
    where: { id: projectCrewId },
    select: {
      contactSubmittedAt: true,
      crewMember: { select: { personId: true, w9OnFile: true } },
      documents: LATEST_DEAL_MEMO,
    },
  });

  let dealMemo: DealMemoStatus = "not_ready";
  const memo = line?.documents[0];
  if (memo) {
    if (memo.status === "COMPLETED") dealMemo = "signed";
    else if (isDealMemoSignable(memo)) dealMemo = "to_sign";
  }

  let w9: W9Status = "not_requested";
  const personId = line?.crewMember?.personId ?? null;
  if (line?.crewMember?.w9OnFile) {
    w9 = "on_file";
  } else if (personId) {
    const openRequest = await prisma.w9Request.findFirst({
      where: { personId, status: { in: ["REQUESTED", "VIEWED"] } },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });
    if (openRequest) w9 = "requested";
  }

  const contact: "done" | "missing" = line?.contactSubmittedAt ? "done" : "missing";

  const doneCount = [dealMemo === "signed", w9 === "on_file", contact === "done"].filter(Boolean).length;

  return { dealMemo, w9, contact, doneCount, total: 3 };
}

/** For the public page: the W-9 upload token to link to, if one is open. */
export async function findOpenW9Token(personId: string): Promise<string | null> {
  const openRequest = await prisma.w9Request.findFirst({
    where: { personId, status: { in: ["REQUESTED", "VIEWED"] } },
    select: { token: true },
    orderBy: { createdAt: "desc" },
  });
  return openRequest?.token ?? null;
}

/**
 * For the public page: the deal memo's signer token, only when the signer
 * route will serve it (SENT or VIEWED, unexpired). A COMPLETED memo reads
 * "Signed" on the packet and needs no link.
 */
export async function findDealMemoToken(projectCrewId: string): Promise<string | null> {
  const memo = await prisma.document.findFirst({
    where: { projectCrewId, ...LATEST_DEAL_MEMO.where },
    select: LATEST_DEAL_MEMO.select,
    orderBy: LATEST_DEAL_MEMO.orderBy,
  });
  return memo && isDealMemoSignable(memo) ? memo.token : null;
}
