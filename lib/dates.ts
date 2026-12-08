const ADMIN_DATE_LOCALE = "en-US";

// For display strings that need to match the producer's wall-clock day.
// PE seam (C8): the wall-clock zone is TENANT DATA (TenantConfig.ianaTimezone),
// never a code literal. This module is ISOMORPHIC (client components format
// dates too), so the tenant-context lookup is INJECTED: lib/tenant-context
// (server-only) registers the AsyncLocalStorage-backed resolver at module
// load; the client bundle keeps the UTC default.
//
// The resolver only returns a real zone when the surrounding tenant scope was
// stamped with one. A nested async Server Component that re-enters scope with
// `withTenant({ tenantId })` builds a fresh context and loses it: carry it
// back in via lib/tenant-timezone's getTenantTimeZone().
let adminTimeZoneResolver: () => string = () => "UTC";
export function setAdminTimeZoneResolver(resolver: () => string): void {
  adminTimeZoneResolver = resolver;
}
function adminLocalTimeZone(): string {
  return adminTimeZoneResolver();
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();
// Locale-CA produces the YYYY-MM-DD shape we want for ISO date strings.
const isoLocalFormatterCache = new Map<string, Intl.DateTimeFormat>();
function adminIsoLocalFormatter(timeZone?: string): Intl.DateTimeFormat {
  const tz = timeZone || adminLocalTimeZone();
  let f = isoLocalFormatterCache.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: tz,
      });
    } catch {
      // TenantConfig.ianaTimezone is free-form tenant data, so a typo reaches
      // here as a RangeError. A workspace with a bad zone should render the
      // wrong-by-hours UTC day, not crash the page it appears on.
      f = new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        timeZone: "UTC",
      });
    }
    isoLocalFormatterCache.set(tz, f);
  }
  return f;
}

type DateInput = string | Date | null | undefined;

/**
 * A formatter in the producer's wall-clock zone.
 *
 * This used to pin `timeZone: "UTC"` unconditionally, which quietly made every
 * caller of formatAdminDate/formatAdminDateTime a UTC renderer, including the
 * printed estimate, whose own comment claimed the opposite. Only
 * formatAdminDateIso consulted the resolver, so the module delivered on its
 * header for one of its three functions. It now resolves the zone the same way
 * for all three, and the cache is keyed by zone so two tenants in one process
 * cannot share a formatter.
 *
 * An explicit `timeZone` in `options` still wins: a caller that genuinely means
 * UTC (a stored wall-clock value being echoed back verbatim) says so.
 *
 * A zone Intl does not know falls back to UTC, as in adminIsoLocalFormatter:
 * TenantConfig.ianaTimezone is free-form tenant data, and a typo in it should
 * print hours-off times, not take down the page.
 */
function getFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const timeZone = options.timeZone ?? adminLocalTimeZone();
  const key = `${timeZone}|${JSON.stringify(options)}`;
  const cached = formatterCache.get(key);
  if (cached) return cached;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(ADMIN_DATE_LOCALE, {
      ...options,
      timeZone,
    });
  } catch {
    formatter = new Intl.DateTimeFormat(ADMIN_DATE_LOCALE, {
      ...options,
      timeZone: "UTC",
    });
  }
  formatterCache.set(key, formatter);
  return formatter;
}

function parseDate(input: DateInput): Date | null {
  if (!input) return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.valueOf()) ? null : date;
}

export function formatAdminDate(
  input: DateInput,
  options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
  }
): string {
  const date = parseDate(input);
  if (!date) return "";
  return getFormatter(options).format(date);
}

const ADMIN_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

export function formatAdminDateTime(
  input: DateInput,
  options: Intl.DateTimeFormatOptions = ADMIN_DATE_TIME_OPTIONS
): string {
  const date = parseDate(input);
  if (!date) return "";
  return getFormatter(options).format(date);
}

/**
 * formatAdminDateTime's "Sep 26, 2026, 9:30 PM", for a zone the caller names
 * outright. The date-and-time sibling of isoDayInZone, for a component that
 * renders after its page's tenant scope has unwound and so receives the zone
 * as a prop. An empty or missing `timeZone` means "use the scope's".
 */
export function formatAdminDateTimeInZone(input: DateInput, timeZone?: string): string {
  return formatAdminDateTime(
    input,
    timeZone ? { ...ADMIN_DATE_TIME_OPTIONS, timeZone } : ADMIN_DATE_TIME_OPTIONS,
  );
}

/**
 * "September 28, 2026 at 10:49 PM CDT": a date and time that names its own
 * zone, for stamps a reader may keep as a record (a signature, a completion).
 *
 * The zone label comes from the same formatter that picked the hour, so it
 * cannot disagree with it. A hand-written " UTC" suffix after
 * formatAdminDateTime did exactly that once formatAdminDateTime stopped
 * pinning UTC: a 03:49 UTC signature printed as "10:49 PM UTC". If the
 * workspace zone is unknown to Intl the formatter falls back to UTC and the
 * label says "UTC", which is then true.
 */
export function formatAdminDateTimeWithZone(input: DateInput, timeZone?: string): string {
  return formatAdminDateTime(input, {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    ...(timeZone ? { timeZone } : {}),
  });
}

/**
 * Returns a YYYY-MM-DD string in the producer's wall-clock timezone
 * (the tenant's configured zone). Use this instead of `someDate.toISOString().slice(0,10)`
 * for any shoot/DPR/occurredAt date that should match the day the producer
 * was actually on set, not the UTC day.
 */
export function formatAdminDateIso(input: DateInput): string {
  const date = parseDate(input);
  if (!date) return "";
  return adminIsoLocalFormatter().format(date);
}

/**
 * The same YYYY-MM-DD, for a zone the caller names outright.
 *
 * `formatAdminDateIso` resolves the zone from the surrounding tenant scope,
 * which is right nearly everywhere and unavailable on exactly the surfaces
 * that need the calendar day most: the session-less public token pages
 * re-enter scope with `withTenant({ tenantId })`, and that fresh context
 * carries no zone (see lib/tenant-timezone.ts). Those callers already hold the
 * workspace's zone, so they pass it rather than silently falling back to UTC.
 *
 * An empty or missing `timeZone` means "use the scope's", so a caller that has
 * nothing to pass is no worse off than before.
 */
export function isoDayInZone(input: DateInput, timeZone?: string): string {
  const date = parseDate(input);
  if (!date) return "";
  return adminIsoLocalFormatter(timeZone).format(date);
}

const zonePartsFormatterCache = new Map<string, Intl.DateTimeFormat>();
function zonePartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = zonePartsFormatterCache.get(timeZone);
  if (!f) {
    const options: Intl.DateTimeFormatOptions = {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    };
    try {
      f = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
    } catch {
      // Same fallback as adminIsoLocalFormatter: a typo in the tenant's zone
      // reads as UTC rather than a 500.
      f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    }
    zonePartsFormatterCache.set(timeZone, f);
  }
  return f;
}

/** How far the zone's wall clock is ahead of UTC at `instant`, in ms. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = zonePartsFormatter(timeZone).formatToParts(new Date(instant));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wall = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") % 24,
    get("minute"),
    get("second"),
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant a wall-clock time (`wallMs`, read as if it were UTC) happens in
 * `timeZone`. The first guess uses the offset at the wrong instant; the second
 * pass corrects it when a DST change falls in between. A wall time the zone
 * skips (a spring-forward gap) moves forward to the first instant after it.
 */
function wallClockToInstant(wallMs: number, timeZone: string): number {
  const first = wallMs - zoneOffsetMs(wallMs, timeZone);
  const offset = zoneOffsetMs(first, timeZone);
  const second = wallMs - offset;
  return zoneOffsetMs(second, timeZone) === offset
    ? second
    : Math.max(first, second);
}

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The inverse of isoDayInZone: the first or last instant of a YYYY-MM-DD day
 * in `timeZone`. `"start"` is 00:00:00.000 local, `"end"` is 23:59:59.999
 * local, so both print back as the same day through isoDayInZone.
 *
 * For a date-only value that is meant as a day in the workspace, not as UTC
 * midnight. UTC midnight is 6 or 7 PM the evening before anywhere in the US,
 * so it prints as the previous day on every surface that reads the zone.
 *
 * "end" is the next local midnight less 1 ms, not start plus 24 hours: a DST
 * day is 23 or 25 hours long. An empty or missing `timeZone` means "use the
 * scope's", as in isoDayInZone. Anything but a real YYYY-MM-DD day is null.
 */
export function dayBoundaryInZone(
  day: string,
  boundary: "start" | "end",
  timeZone?: string,
): Date | null {
  const match = DAY_ONLY.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const date = Number(match[3]);
  const midnight = new Date(Date.UTC(year, month, date));
  // Date.UTC rolls 2026-02-31 over to March 3; refuse it instead.
  if (midnight.getUTCMonth() !== month || midnight.getUTCDate() !== date) {
    return null;
  }
  const tz = timeZone || adminLocalTimeZone();
  if (boundary === "start") {
    return new Date(wallClockToInstant(midnight.getTime(), tz));
  }
  return new Date(wallClockToInstant(Date.UTC(year, month, date + 1), tz) - 1);
}

/**
 * A YYYY-MM-DD string for a date, read in the BROWSER's zone.
 *
 * Use only in a client component, and only to seed a `<input type="date">`
 * default. `formatAdminDateIso` is the right function everywhere else, but it
 * resolves the tenant's zone from AsyncLocalStorage, which only exists on the
 * server: in a client bundle the resolver is still the "UTC" default, so
 * calling it there is indistinguishable from the bug it fixes.
 *
 * `.toISOString().slice(0, 10)` is what this replaces. It renders the UTC
 * calendar day, so a producer opening a form after ~6pm Central pre-filled
 * TOMORROW and stored it. Reading the local date parts instead gives the day
 * the producer is actually having.
 *
 * The limit, stated plainly: this is the browser's zone, not the tenant's.
 * They differ only for a user working outside their workspace's zone, which is
 * a much smaller and much less surprising error than always being wrong after
 * 6pm. When a server component can resolve the value and pass it down as a
 * prop, prefer that (see the DPR new-day page) and skip this entirely.
 */
export function todayIsoInBrowserZone(base: Date = new Date()): string {
  const year = base.getFullYear();
  const month = String(base.getMonth() + 1).padStart(2, "0");
  const day = String(base.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns a human-readable relative time string (e.g. "5m ago", "2d ago").
 */
export function relativeTime(dateStr: string): string {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return `${Math.floor(diffDays / 30)}mo ago`;
}
