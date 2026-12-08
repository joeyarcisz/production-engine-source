/**
 * Crew-intake review queue (crew-intake-completion loop, items 5 + 6).
 *
 * A crew-profile submission stamps Person.crewIntakeSubmittedAt. A producer
 * clears it from the /admin/people banner, which stamps crewIntakeReviewedAt.
 *
 * "Unreviewed" = submitted at least once AND not reviewed since the latest
 * submission: crewIntakeSubmittedAt != null AND (crewIntakeReviewedAt is null
 * OR crewIntakeReviewedAt < crewIntakeSubmittedAt). The second clause re-flags
 * a person who resubmits after a prior review, without ever clearing the
 * prior review timestamp.
 *
 * The where clause lives here so the banner count and the review list can
 * never drift apart. Tenant scoping is handled by the lib/prisma extension
 * (auto-filters Person reads by the active tenant), exactly as the rest of
 * the /admin/people page relies on; no explicit tenantId is threaded here.
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export interface CrewIntakeSubmission {
  id: string;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  instagramHandle: string | null;
  website: string | null;
  dayRateCents: number | null;
  kitFeeCents: number | null;
  gearNotes: string | null;
  submittedAt: string; // ISO
}

export function unreviewedIntakeWhere(): Prisma.PersonWhereInput {
  return {
    deletedAt: null,
    isShared: false,
    crewIntakeSubmittedAt: { not: null },
    OR: [
      { crewIntakeReviewedAt: null },
      { crewIntakeReviewedAt: { lt: prisma.person.fields.crewIntakeSubmittedAt } },
    ],
  };
}

export function countUnreviewedIntake(): Promise<number> {
  return prisma.person.count({ where: unreviewedIntakeWhere() });
}

export async function listUnreviewedIntake(
  limit = 100,
): Promise<CrewIntakeSubmission[]> {
  const rows = await prisma.person.findMany({
    where: unreviewedIntakeWhere(),
    orderBy: { crewIntakeSubmittedAt: "desc" },
    take: limit,
    select: {
      id: true,
      displayName: true,
      primaryEmail: true,
      phoneMobile: true,
      instagramHandle: true,
      website: true,
      dayRateCents: true,
      kitFeeCents: true,
      gearNotes: true,
      crewIntakeSubmittedAt: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    displayName: r.displayName,
    primaryEmail: r.primaryEmail,
    phoneMobile: r.phoneMobile,
    instagramHandle: r.instagramHandle,
    website: r.website,
    dayRateCents: r.dayRateCents,
    kitFeeCents: r.kitFeeCents,
    gearNotes: r.gearNotes,
    // submittedAt is guaranteed non-null by the where clause.
    submittedAt: (r.crewIntakeSubmittedAt as Date).toISOString(),
  }));
}
