/**
 * Turns the one configured Cal.com booking URL into the three values the
 * inline embed needs, without introducing a second copy of the "is this a
 * real cal.com https URL" question.
 *
 * lib/marketing-booking.ts already owns that question: it reads
 * CAL_DEMO_BOOKING_URL, rejects anything that is not https on cal.com or a
 * cal.com subdomain, and returns null otherwise. Calling it here means the
 * embed inherits the same answer. If it ever tightens, this tightens with it,
 * and a misconfigured deployment renders the "scheduler unavailable" state
 * instead of loading a script from wherever the env var pointed.
 */
import { marketingBookingUrl } from "@/lib/marketing-booking";

export interface CalEmbedTarget {
  /** The validated booking URL, used verbatim for the no-JavaScript link. */
  bookingUrl: string;
  /** Cal's own name for the event path, e.g. "production-engine/demo". */
  calLink: string;
  /** Origin of the same validated URL. The embed script is loaded from here,
   * so the script source is constrained by the host check above. */
  origin: string;
}

export function demoEmbedTarget(): CalEmbedTarget | null {
  // Name and email are what marketingBookingUrl prefills for a visitor who
  // already filled in the intake form. A visitor landing on /demo has typed
  // nothing yet, so they are passed empty and stripped below rather than
  // prefilling Cal's form with two blank strings.
  const configured = marketingBookingUrl({
    intent: "demo",
    name: "",
    email: "",
  });
  if (!configured) return null;

  const url = new URL(configured);
  url.searchParams.delete("name");
  url.searchParams.delete("email");

  const calLink = url.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
  if (calLink.length === 0) return null;

  return { bookingUrl: url.toString(), calLink, origin: url.origin };
}
