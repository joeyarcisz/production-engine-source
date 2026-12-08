import { prisma } from "./prisma";
import { syncProjectCrewToBudgetLine } from "./project-crew-sync";

/**
 * A signed crew deal memo IS the booking. It is the document that states the
 * role and the rate and that the crew member agrees to, so completing it
 * advances the Crew & Pay roster line to booked. Only forward: a line already
 * `booked`, `paid` or `cancelled` is not walked backwards by a memo signed
 * late. Twin of the donor's crewDealMemoBooking step in its sign route.
 *
 * Returns true when a line was advanced.
 */
export async function bookRosterLineForSignedDealMemo(document: {
  projectCrewId: string | null;
  template: { slug: string };
}): Promise<boolean> {
  if (document.template.slug !== "crew-deal-memo" || !document.projectCrewId) return false;
  const advanced = await prisma.projectCrew.updateMany({
    where: {
      id: document.projectCrewId,
      // Null is spelled out because SQL IN never matches it, and a roster line
      // added straight from the CRM carries no status at all: that line has to
      // advance on signature like any other.
      OR: [{ bookingStatus: null }, { bookingStatus: { in: ["suggested", "held"] } }],
    },
    data: { bookingStatus: "booked" },
  });
  if (advanced.count > 0) await syncProjectCrewToBudgetLine(document.projectCrewId);
  return advanced.count > 0;
}
