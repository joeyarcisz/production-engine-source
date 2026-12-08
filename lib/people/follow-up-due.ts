export type FollowUpDueTone = "overdue" | "soon" | "future" | "done";

export interface FollowUpDue {
  label: string;
  tone: FollowUpDueTone;
}

const DAY_MS = 86_400_000;

/**
 * The calendar day an instant falls on in one named zone, as `YYYY-MM-DD`.
 *
 * Deliberately takes the zone as an argument instead of reading it from
 * `lib/dates`. That module resolves the tenant zone from AsyncLocalStorage,
 * which exists on the server and not in the browser, so the same call there
 * returns the workspace zone during SSR and "UTC" after hydration. This file
 * has to produce one string in both places, so the zone travels as data.
 *
 * `lib/client-invoice-payment.ts` has the same helper, but that module pulls in
 * prisma and node:crypto and cannot cross into a client bundle.
 */
function dayKeyInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * The due-date label on a follow-up row ("3d late", "tomorrow", "Aug 14").
 *
 * This lives in lib rather than inside FollowUpSection because it has to
 * produce the same string on the server as in the browser. The section is a
 * client component, so it renders once into the server HTML and again at
 * hydration; a label that disagrees across the two is React error #418 on
 * every load of the contact page.
 *
 * The version this replaces read the host timezone twice, once through
 * `new Date().setHours(0, 0, 0, 0)` to decide which day "today" is, and once
 * through `toLocaleDateString()` to name the due day. A UTC server and a
 * Chicago browser then disagreed whenever exactly one of the two instants fell
 * in the hours where their calendar dates differ, rendering "26d late" against
 * "27d late" for the same row. (It also called `setHours` on `due`, mutating
 * the Date it went on to format.)
 *
 * Comparing two calendar days in ONE named zone, each parsed back at UTC
 * midnight, keeps the arithmetic exact and independent of where it runs.
 *
 * @param timeZone the workspace's IANA zone, threaded from the server so both
 *   renders agree. PE stores it on TenantConfig; a code literal would be wrong
 *   for every workspace but one.
 * @param now the current instant, injectable so tests can pin it.
 */
export function formatFollowUpDue(
  iso: string,
  options: { timeZone: string; now?: Date },
): FollowUpDue {
  const { timeZone, now = new Date() } = options;

  const dueDate = new Date(iso);
  if (Number.isNaN(dueDate.valueOf())) return { label: "", tone: "future" };

  const dueDay = Date.parse(`${dayKeyInZone(dueDate, timeZone)}T00:00:00Z`);
  const today = Date.parse(`${dayKeyInZone(now, timeZone)}T00:00:00Z`);
  if (Number.isNaN(dueDay) || Number.isNaN(today)) {
    return { label: "", tone: "future" };
  }

  const diffDays = Math.round((dueDay - today) / DAY_MS);
  if (diffDays < 0) {
    return { label: `${Math.abs(diffDays)}d late`, tone: "overdue" };
  }
  if (diffDays === 0) return { label: "today", tone: "soon" };
  if (diffDays === 1) return { label: "tomorrow", tone: "soon" };
  if (diffDays <= 7) return { label: `in ${diffDays}d`, tone: "soon" };
  return {
    label: new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
    }).format(dueDate),
    tone: "future",
  };
}
