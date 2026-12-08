/**
 * Date rules for /api/v1 (spec FR-006), each matching how the app stores the
 * value it reads:
 *
 *  - A shoot day is stored at noon UTC and the app reads it in the workspace
 *    zone (lib/call-sheet-days.ts, isoDayInZone), so v1 does the same.
 *  - Project start and end dates and a deliverable's due date are written
 *    from a bare YYYY-MM-DD as UTC midnight (lib/admin-date-input.ts
 *    normalizeAdminDateInput, and `new Date("YYYY-MM-DD")` in the deliverable
 *    routes), so they read back as that UTC date. Reading them in a zone west
 *    of UTC would give the day before.
 *  - Every other instant is ISO 8601 in UTC.
 */
import { isoDayInZone } from "@/lib/dates";

/** A shoot day's calendar date in the workspace zone, YYYY-MM-DD. */
export function shootDayDate(value: Date, timeZone: string): string {
  return isoDayInZone(value, timeZone);
}

/** A date-only value stored as UTC midnight, YYYY-MM-DD. */
export function utcDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** An instant, ISO 8601 UTC. */
export function timestamp(value: Date): string;
export function timestamp(value: Date | null): string | null;
export function timestamp(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}
