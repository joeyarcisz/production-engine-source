/**
 * Conflict detection for a crew row that has no Person.
 *
 * The Person-side check (app/api/production/people/[id]/conflicts) looks for
 * Bookings and Holds whose `resourceId` is the Person id. That misses two real
 * shapes:
 *
 *   - The pre-pro holds page writes the CREW MEMBER id into `Hold.resourceId`,
 *     not a Person id, so a hold placed there was invisible to the Person-side
 *     query even for crew that DO have a Person.
 *   - A crew row with no Person has no Person id to query with at all, and
 *     those are the rows the booking picker now offers.
 *
 * Either way the form answered "no conflicts" for someone who is already held.
 * This reads the crew side directly: both the typed `crewMemberId` foreign key
 * and the polymorphic `(resourceType: PERSON, resourceId)` pair, because the
 * repository writes both shapes.
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

/**
 * A commitment on a project the producer deleted is not a commitment.
 *
 * Deleting a project is a soft delete, and it does not touch the Bookings and
 * Holds underneath it. Every conflict reader used to see those rows, so a crew
 * member stayed "already booked" for dates on a project that is gone from every
 * list in the app: the producer is shown a clash they cannot open, cannot
 * cancel, and cannot clear.
 *
 * Compose these with `AND: [...]` rather than spreading them. The hold filter
 * carries an `OR`, and so do the resource-matching clauses these sit beside, so
 * a spread silently drops one of the two.
 */
export const LIVE_PROJECT_BOOKING: Prisma.BookingWhereInput = {
  project: { deletedAt: null },
};

/** The hold twin. A hold with no project at all is somebody's own time; it stays. */
export const LIVE_PROJECT_HOLD: Prisma.HoldWhereInput = {
  OR: [{ projectId: null }, { project: { deletedAt: null } }],
};

export interface CrewConflict {
  id: string;
  source: "booking" | "hold";
  projectId: string;
  projectTitle: string;
  startDate: string;
  endDate: string;
  rate?: number | null;
  status: string;
  projection: "crew";
}

export interface CrewConflictWindow {
  startsAt: Date;
  endsAt: Date;
}

export async function findCrewMemberConflicts(
  crewMemberId: string,
  { startsAt, endsAt }: CrewConflictWindow,
): Promise<CrewConflict[]> {
  if (!crewMemberId) return [];

  const overlaps = { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };
  const holdOverlaps = { startDate: { lt: endsAt }, endDate: { gt: startsAt } };
  const pointsAtCrewRow = {
    OR: [
      { crewMemberId },
      { resourceType: "PERSON" as const, resourceId: crewMemberId },
    ],
  };

  const [bookings, holds] = await Promise.all([
    prisma.booking.findMany({
      where: {
        ...overlaps,
        ...pointsAtCrewRow,
        status: { not: "CANCELLED" },
        AND: [LIVE_PROJECT_BOOKING],
      },
      select: {
        id: true,
        projectId: true,
        startsAt: true,
        endsAt: true,
        rateCents: true,
        status: true,
        project: { select: { name: true } },
      },
    }),
    prisma.hold.findMany({
      where: {
        ...holdOverlaps,
        ...pointsAtCrewRow,
        status: { in: ["pending", "confirmed"] },
        AND: [LIVE_PROJECT_HOLD],
      },
      select: {
        id: true,
        projectId: true,
        startDate: true,
        endDate: true,
        status: true,
      },
    }),
  ]);

  const holdProjectIds = Array.from(
    new Set(holds.flatMap((row) => (row.projectId ? [row.projectId] : []))),
  );
  const holdProjects = holdProjectIds.length
    ? await prisma.project.findMany({
        where: { id: { in: holdProjectIds } },
        select: { id: true, name: true },
      })
    : [];
  const projectNames = new Map(holdProjects.map((row) => [row.id, row.name]));

  return [
    ...bookings.flatMap((row) => row.startsAt && row.endsAt ? [{
      id: row.id,
      source: "booking" as const,
      projectId: row.projectId,
      projectTitle: row.project.name,
      startDate: row.startsAt.toISOString(),
      endDate: row.endsAt.toISOString(),
      rate: row.rateCents,
      status: row.status,
      projection: "crew" as const,
    }] : []),
    ...holds.flatMap((row) => row.startDate && row.endDate ? [{
      id: row.id,
      source: "hold" as const,
      projectId: row.projectId ?? "",
      projectTitle: row.projectId
        ? (projectNames.get(row.projectId) ?? "Unassigned")
        : "Unassigned",
      startDate: row.startDate.toISOString(),
      endDate: row.endDate.toISOString(),
      status: row.status,
      projection: "crew" as const,
    }] : []),
  ];
}
