/**
 * One shape for an availability request on the wire, used by the send route,
 * the roster list route, and the Crew & Pay table. Kept beside the pure logic
 * rather than inside a route so the two routes cannot drift into disagreeing
 * about what the producer sees.
 *
 * Rows store integer cents. The wire still speaks dollars, matching
 * ProjectCrew's donor payload aliases.
 */
import type { CrewAvailabilityRequest } from "@prisma/client";

export interface AvailabilityRequestView {
  projectCrewId: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  url: string;
  /** Resend never accepted it, so nothing was delivered. */
  failed: boolean;
  emailStatus: string;
  sentAt: string | null;
  viewed: boolean;
  lastViewedAt: string | null;
  response: string;
  respondedAt: string | null;
  responseNote: string | null;
  revoked: boolean;
  dayRate: number | null;
  startDate: string | null;
  endDate: string | null;
}

function centsToDollars(cents: number | null | undefined): number | null {
  return cents == null ? null : cents / 100;
}

export function serializeAvailabilityRequest(
  row: CrewAvailabilityRequest,
  url: string,
): AvailabilityRequestView {
  return {
    projectCrewId: row.projectCrewId,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    url,
    failed:
      row.emailStatus === "failed" ||
      row.emailStatus === "bounced" ||
      row.emailStatus === "complained",
    emailStatus: row.emailStatus,
    sentAt: row.emailSentAt?.toISOString() ?? null,
    viewed: row.firstViewedAt != null,
    lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
    response: row.response,
    respondedAt: row.respondedAt?.toISOString() ?? null,
    responseNote: row.responseNote,
    revoked: row.revokedAt != null,
    dayRate: centsToDollars(row.dayRateCents),
    startDate: row.startDate?.toISOString() ?? null,
    endDate: row.endDate?.toISOString() ?? null,
  };
}

/**
 * A stable fingerprint of who has answered what.
 *
 * The Crew & Pay tab re-pulls the roster when this changes, because an answer
 * arrives from the crew member's phone and flips the booking status behind the
 * producer's back. Sorted so a re-ordered response is not mistaken for a new
 * answer, which would refresh the page under the producer for no reason.
 */
export function crewAnswerSignature(
  rows: Pick<AvailabilityRequestView, "projectCrewId" | "response">[],
): string {
  return rows
    .map((row) => `${row.projectCrewId}:${row.response}`)
    .sort()
    .join("|");
}
