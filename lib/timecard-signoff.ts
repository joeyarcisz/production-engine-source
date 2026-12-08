/**
 * Crew sign-off on their own timecards (Timecards PR B).
 *
 * Each crew line on a job gets one private link. Through it the crew member
 * sees their cards for that job and either signs a card or flags a problem
 * with it. A signature covers the exact hours on the card: editing the hours
 * clears it (app/api/production/projects/[id]/timecards/[timecardId]), and a
 * sign only lands if the hours still match what the crew member was shown.
 *
 * Approval stays the producer's. Signing never approves and approval never
 * needs a signature, so a crew member who never opens the link cannot hold up
 * payroll.
 */
import { z } from "zod";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { generatePublicToken } from "./tokens";

export function buildTimecardSignoffUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/tc/${token}`;
}

/** The crew line's link, created on first ask. Idempotent under a race. */
export async function getOrCreateTimecardSignoffLink(projectId: string, projectCrewId: string) {
  const { tenantId } = requireTenant();
  return prisma.timecardSignoffLink.upsert({
    where: { tenantId_projectCrewId: { tenantId, projectCrewId } },
    create: { tenantId, projectId, projectCrewId, token: generatePublicToken() },
    update: {},
    select: { id: true, token: true, createdAt: true },
  });
}

export const SignoffActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("sign"),
    timecardId: z.string().min(1),
    /** timecardHoursKey() of the card as the crew member saw it. */
    seenHours: z.string().min(1).max(200),
    name: z.string().trim().min(2, "Type your name to sign.").max(120),
  }),
  z.object({
    action: z.literal("flag"),
    timecardId: z.string().min(1),
    seenHours: z.string().min(1).max(200),
    note: z.string().trim().min(3, "Say what looks wrong.").max(1000),
  }),
]);
export type SignoffAction = z.infer<typeof SignoffActionSchema>;

export type SignoffResult =
  | { ok: true }
  | { ok: false; status: 404 | 409; error: string };

type HoursFields = {
  workDate: Date;
  callTime: string;
  mealOutTime: string | null;
  mealInTime: string | null;
  wrapTime: string;
  totalCents: number;
};

/**
 * What a signature vouches for. Approval does not change it, so a producer
 * approving a card while the crew member reads it does not bounce their sign.
 */
export function timecardHoursKey(card: HoursFields): string {
  return [
    card.workDate.toISOString().slice(0, 10),
    card.callTime,
    card.mealOutTime ?? "",
    card.mealInTime ?? "",
    card.wrapTime,
    card.totalCents,
  ].join("|");
}

/**
 * Applies a sign or a flag to one of the link's own cards. The write is
 * conditional on the card belonging to this crew line on this job and on its
 * hours still being the ones the crew member was shown, so a producer's edit
 * in between can never collect a signature for hours nobody read.
 */
export async function applySignoffAction(
  link: { projectId: string; projectCrewId: string },
  action: SignoffAction,
): Promise<SignoffResult> {
  const where = {
    id: action.timecardId,
    projectId: link.projectId,
    projectCrewId: link.projectCrewId,
  };
  const card = await prisma.timecard.findFirst({
    where,
    select: { workDate: true, callTime: true, mealOutTime: true, mealInTime: true, wrapTime: true, totalCents: true },
  });
  if (!card) return { ok: false, status: 404, error: "That timecard is not on this link." };
  const changed = {
    ok: false as const,
    status: 409 as const,
    error: "These hours changed since you opened the page. Reload and check them again.",
  };
  if (timecardHoursKey(card) !== action.seenHours) return changed;

  const now = new Date();
  const data =
    action.action === "sign"
      ? { crewSignedAt: now, crewSignedName: action.name, crewFlaggedAt: null, crewFlagNote: null }
      : { crewFlaggedAt: now, crewFlagNote: action.note, crewSignedAt: null, crewSignedName: null };
  // Conditional on the same hours, so an edit landing between the read above
  // and this write still cannot collect the signature.
  const done = await prisma.timecard.updateMany({ where: { ...where, ...card }, data });
  return done.count === 0 ? changed : { ok: true };
}

/** Fields that must be cleared whenever a card's hours change. */
export const CLEAR_CREW_SIGNOFF = {
  crewSignedAt: null,
  crewSignedName: null,
  crewFlaggedAt: null,
  crewFlagNote: null,
} as const;

export type TimecardProgress = {
  total: number;
  approved: number;
  signed: number;
  flagged: number;
};

/** Per-job counts for the payroll page. Only jobs with at least one card appear. */
export async function timecardProgressByProject(projectIds: string[]): Promise<Map<string, TimecardProgress>> {
  const out = new Map<string, TimecardProgress>();
  if (projectIds.length === 0) return out;
  const cards = await prisma.timecard.findMany({
    where: { projectId: { in: projectIds } },
    select: { projectId: true, approvedAt: true, crewSignedAt: true, crewFlaggedAt: true },
  });
  for (const card of cards) {
    const row = out.get(card.projectId) ?? { total: 0, approved: 0, signed: 0, flagged: 0 };
    row.total += 1;
    if (card.approvedAt) row.approved += 1;
    if (card.crewSignedAt) row.signed += 1;
    if (card.crewFlaggedAt) row.flagged += 1;
    out.set(card.projectId, row);
  }
  return out;
}
