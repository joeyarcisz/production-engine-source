/**
 * The startwork steps, and the two pure rules over them.
 *
 * Split out of startwork-roster.ts, which imports prisma at top level:
 * StartworkRosterRow is a client component and needs the step list, so
 * importing it from the roster module dragged the server database stack into
 * the browser bundle and Turbopack refused to build the page. Same hazard the
 * wrap ExternalPaymentPanel avoids by keeping its own cents formatter.
 *
 * Nothing here touches the database, so both sides can import it.
 */

/** The four steps the cockpit tile counts. Order is the order they happen. */
export const STARTWORK_STEPS = [
  { key: "w9Received", label: "W-9" },
  { key: "directDepositOnFile", label: "Direct deposit" },
  { key: "i9Verified", label: "I-9" },
  { key: "dealMemoOnFile", label: "Deal memo" },
] as const;

export type StartworkStep = (typeof STARTWORK_STEPS)[number]["key"];

/** True when every step is done. Matches the cockpit tile's own predicate. */
export function isStartworkComplete(row: {
  w9Received: boolean;
  directDepositOnFile: boolean;
  i9Verified: boolean;
  dealMemoOnFile: boolean;
}): boolean {
  return STARTWORK_STEPS.every(({ key }) => row[key]);
}

/** The crew member ids a project's non-cancelled person bookings point at. */
export function bookedCrewMemberIds(
  bookings: ReadonlyArray<{
    crewMemberId: string | null;
    resourceType: string;
    resourceId: string | null;
  }>,
): string[] {
  const ids = new Set<string>();
  for (const booking of bookings) {
    if (booking.crewMemberId) ids.add(booking.crewMemberId);
    else if (booking.resourceType === "PERSON" && booking.resourceId) {
      ids.add(booking.resourceId);
    }
  }
  return [...ids];
}
