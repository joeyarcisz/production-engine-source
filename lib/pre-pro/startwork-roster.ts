/**
 * Who is on a project's startwork roster, and how far along each one is.
 *
 * The pre-pro cockpit has always shown a "Startwork incomplete" tile counting
 * booked crew whose packet is missing any of the four steps. Three of those
 * four had no writer a producer could reach: `lib/w9-requests.ts` flips
 * `w9Received` when a W9 comes back, and `directDepositOnFile`, `i9Verified`
 * and `dealMemoOnFile` were settable only through
 * `PATCH /api/pre-pro/startwork/[id]`, which nothing in the product called.
 * There was no startwork screen at all. The tile counted a number that could
 * never reach zero.
 *
 * The roster lives here rather than in either consumer so the tile and the
 * page cannot disagree about who is on it. They read the same rows through the
 * same rule.
 *
 * WHY BOTH ID SHAPES
 * A booking points at its crew member two ways: the typed `crewMemberId` FK,
 * and the polymorphic `(resourceType: PERSON, resourceId)` pair. Different
 * paths in this product write different shapes, the same split
 * lib/people/crew-conflicts.ts already handles. Reading only one of them drops
 * crew off the roster, and the person dropped is the one nobody chases for a
 * W9.
 */
import { prisma } from "@/lib/prisma";
import { bookedCrewMemberIds } from "@/lib/pre-pro/startwork-steps";

// Re-exported so server callers keep one import for the whole roster concept.
export {
  bookedCrewMemberIds,
  isStartworkComplete,
  STARTWORK_STEPS,
  type StartworkStep,
} from "@/lib/pre-pro/startwork-steps";

export interface StartworkRosterRow {
  crewMemberId: string;
  name: string;
  /** The Person a W-9 request is addressed to; null for an unlinked crew row. */
  personId: string | null;
  /** Null until a packet is opened for this person on this project. */
  packetId: string | null;
  w9Received: boolean;
  directDepositOnFile: boolean;
  i9Verified: boolean;
  dealMemoOnFile: boolean;
}

/**
 * Everyone booked onto this project, with their packet state. Crew with no
 * packet yet appear with every step false and `packetId: null`, because "we
 * have not started their paperwork" is the state a producer most needs to see.
 */
export async function loadStartworkRoster(
  projectId: string,
): Promise<StartworkRosterRow[]> {
  const bookings = await prisma.booking.findMany({
    where: { projectId, status: { not: "CANCELLED" } },
    select: { crewMemberId: true, resourceType: true, resourceId: true },
  });
  const crewIds = bookedCrewMemberIds(
    bookings.map((booking) => ({
      crewMemberId: booking.crewMemberId,
      resourceType: booking.resourceType as string,
      resourceId: booking.resourceId,
    })),
  );
  if (crewIds.length === 0) return [];

  // A booking's resourceId can also be a Person id, so an id that matches no
  // crew member simply drops out here rather than becoming a nameless row.
  const [crew, packets] = await Promise.all([
    prisma.crewMember.findMany({
      where: { id: { in: crewIds } },
      select: { id: true, name: true, personId: true },
      orderBy: { name: "asc" },
    }),
    prisma.startworkPacket.findMany({
      where: { projectId, crewMemberId: { in: crewIds } },
      select: {
        id: true,
        crewMemberId: true,
        w9Received: true,
        directDepositOnFile: true,
        i9Verified: true,
        dealMemoOnFile: true,
      },
    }),
  ]);

  const byCrew = new Map(packets.map((packet) => [packet.crewMemberId, packet]));
  return crew.map((member) => {
    const packet = byCrew.get(member.id);
    return {
      crewMemberId: member.id,
      name: member.name,
      personId: member.personId,
      packetId: packet?.id ?? null,
      w9Received: packet?.w9Received ?? false,
      directDepositOnFile: packet?.directDepositOnFile ?? false,
      i9Verified: packet?.i9Verified ?? false,
      dealMemoOnFile: packet?.dealMemoOnFile ?? false,
    };
  });
}
