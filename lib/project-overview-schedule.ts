import { isoDayInZone } from "./dates";
import { toAdminDateInputValue } from "./admin-date-input";

/** Schedule dates encode calendar days; only the current instant needs a zone. */
export function getOverviewSchedule<T extends { date: string }>(
  days: readonly T[],
  workspaceTimeZone: string,
  now: Date = new Date(),
): { upcoming: T[]; countdown: string | null } {
  const today = isoDayInZone(now, workspaceTimeZone);
  const datedDays = days
    .map((day) => ({ day, date: toAdminDateInputValue(day.date) }))
    .filter(({ date }) => date !== "" && date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const nextDate = datedDays[0]?.date;
  // Compare synthetic UTC midnights, so a 23- or 25-hour day still counts as one.
  const daysUntil = nextDate
    ? Math.round((Date.parse(`${nextDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
    : null;
  return {
    upcoming: datedDays.map(({ day }) => day),
    countdown: daysUntil === null ? null : daysUntil === 0 ? "Today" : daysUntil === 1 ? "Tomorrow" : `in ${daysUntil} days`,
  };
}
