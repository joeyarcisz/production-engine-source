import { prisma } from "@/lib/prisma";

/** The scoped client or a transaction handle from it. Same shape commitment-ledger uses. */
type RosterClient = Pick<typeof prisma, "projectCrew">;

/**
 * The Crew tab (ProjectCrew: who, what role, what rate) and the Bookings
 * section (Booking: which dates, locked rate) were written in different
 * phases and never met. A producer booked a gaffer for three days and the
 * roster still said "Set status"; the roster said "Booked" and the bookings
 * list was empty. Two helpers close that gap in both directions.
 */

export interface ProjectCrewBooking {
  id: string;
  startDate: string | null;
  endDate: string | null;
}

/**
 * Roster rows carry the active bookings for their crew member on this
 * project. Cancelled bookings drop out: a cancelled booking is a date that
 * is no longer held, not a date to print on the roster.
 */
export async function attachCrewBookings<T extends { crewMemberId: string | null }>(
  projectId: string,
  rows: T[],
): Promise<Array<T & { bookings: ProjectCrewBooking[] }>> {
  const crewMemberIds = rows.flatMap((row) => (row.crewMemberId ? [row.crewMemberId] : []));
  const bookings = crewMemberIds.length === 0
    ? []
    : await prisma.booking.findMany({
        where: { projectId, crewMemberId: { in: crewMemberIds }, cancelledAt: null },
        select: { id: true, crewMemberId: true, startsAt: true, endsAt: true },
        orderBy: { startsAt: "asc" },
      });
  const byCrewMember = new Map<string, ProjectCrewBooking[]>();
  for (const booking of bookings) {
    if (!booking.crewMemberId) continue;
    const list = byCrewMember.get(booking.crewMemberId) ?? [];
    list.push({
      id: booking.id,
      startDate: booking.startsAt?.toISOString() ?? null,
      endDate: booking.endsAt?.toISOString() ?? null,
    });
    byCrewMember.set(booking.crewMemberId, list);
  }
  return rows.map((row) => ({
    ...row,
    bookings: row.crewMemberId ? byCrewMember.get(row.crewMemberId) ?? [] : [],
  }));
}

/**
 * Booking statuses a new booking may overwrite. `paid` and `cancelled` are
 * decisions the producer made on purpose; a fresh booking on top of them is
 * for the producer to reconcile, not for this helper to undo.
 */
const OVERWRITABLE_STATUSES = new Set<string | null>([null, "suggested", "held"]);

export interface EnsureRosterRowInput {
  tenantId: string;
  projectId: string;
  crewMember: { id: string; name: string; role: string; dayRateCents: number | null; kitFeeCents: number | null };
  /** The rate locked on the booking, in cents. Fills the roster rate only when the row is new. */
  rateCents: number | null;
}

export type EnsureRosterRowResult =
  | { projectCrewId: string; outcome: "created" }
  | { projectCrewId: string; outcome: "marked_booked" }
  | { projectCrewId: string; outcome: "unchanged" };

/**
 * A booking for a crew member means that person is on the project. If the
 * roster does not have them, add them, marked booked, with the booking's
 * rate; if it has them as suggested or held, mark them booked. Runs inside
 * the booking's transaction so the roster and the booking land together.
 */
export async function ensureRosterRowForBooking(
  tx: RosterClient,
  input: EnsureRosterRowInput,
): Promise<EnsureRosterRowResult> {
  const existing = await tx.projectCrew.findFirst({
    where: { projectId: input.projectId, crewMemberId: input.crewMember.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, bookingStatus: true },
  });
  if (existing) {
    if (!OVERWRITABLE_STATUSES.has(existing.bookingStatus)) {
      return { projectCrewId: existing.id, outcome: "unchanged" };
    }
    await tx.projectCrew.update({ where: { id: existing.id }, data: { bookingStatus: "booked" } });
    return { projectCrewId: existing.id, outcome: "marked_booked" };
  }
  const created = await tx.projectCrew.create({
    data: {
      tenantId: input.tenantId,
      projectId: input.projectId,
      crewMemberId: input.crewMember.id,
      name: input.crewMember.name,
      role: input.crewMember.role,
      dayRateCents: input.rateCents ?? input.crewMember.dayRateCents,
      kitFeeCents: input.crewMember.kitFeeCents,
      bookingStatus: "booked",
    },
    select: { id: true },
  });
  return { projectCrewId: created.id, outcome: "created" };
}
