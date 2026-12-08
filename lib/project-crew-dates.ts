import type { ProjectCrewBooking } from "@/lib/production-types";

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function dayLabel(iso: string): string {
  return DAY.format(new Date(iso));
}

/**
 * "Mar 3", "Mar 3 to Mar 5", or "Mar 3 to Mar 5, Mar 12" for several
 * bookings. Booking windows are stored as UTC midnight to 23:59:59.999, so
 * the calendar day is read in UTC; a local-time read would print the day
 * before for any producer west of Greenwich.
 */
export function formatBookedDates(bookings: ReadonlyArray<ProjectCrewBooking>): string {
  return bookings
    .map((booking) => {
      if (!booking.startDate) return null;
      const start = dayLabel(booking.startDate);
      const end = booking.endDate ? dayLabel(booking.endDate) : start;
      return start === end ? start : `${start} to ${end}`;
    })
    .filter((label): label is string => label !== null)
    .join(", ");
}
