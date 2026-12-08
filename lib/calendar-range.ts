export type CalendarRange = { start: Date | null; end: Date | null };

function parseBoundary(value: string | null, endOfDay: boolean): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("Calendar dates must use YYYY-MM-DD");
  const date = new Date(
    `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`,
  );
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Calendar date is invalid");
  }
  return date;
}

export function parseCalendarRange(
  startDate: string | null,
  endDate: string | null,
): CalendarRange {
  const start = parseBoundary(startDate, false);
  const end = parseBoundary(endDate, true);
  if (start && end && end < start)
    throw new Error("Calendar range is inverted");
  return { start, end };
}

/** Includes any event interval that overlaps the requested UTC date window. */
export function calendarOverlapFilter({ start, end }: CalendarRange) {
  const AND: Record<string, unknown>[] = [];
  if (end) AND.push({ startAt: { lte: end } });
  if (start) {
    AND.push({
      OR: [{ endAt: { gte: start } }, { endAt: null, startAt: { gte: start } }],
    });
  }
  return AND.length ? { AND } : {};
}
