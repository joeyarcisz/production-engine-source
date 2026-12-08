/**
 * How many days of a free trial are left, counted the way a person counts.
 *
 * Lives here rather than in the banner because the banner may not read the
 * clock. `components/app/TrialNotice.tsx` renders the shell on every
 * authenticated page, and a component that calls `new Date()` during render
 * does not render identically for the same inputs. The current time is an
 * input, so it is passed in, and the only caller that has one is a Server
 * Component (`app/app/layout.tsx`).
 *
 * CALENDAR DAYS, NOT ELAPSED HOURS. The count is the number of dates between
 * today and the end date on the workspace's own calendar, so a fourteen-day
 * trial reads "14 days left" for the whole of day one and "Free trial ends
 * today" for the whole of the last day. Elapsed-hours arithmetic cannot do
 * both: rounding down loses day one (13 a minute after signup), rounding up
 * loses the last day (the final 24 hours become "1 day left" and the "ends
 * today" line is never printed).
 *
 * It also makes this banner agree with the rest of the product. Workspace
 * settings and the arrival screen print the end DATE, resolved through the
 * same tenant zone (lib/dates). Counting dates in that zone means "ends today"
 * lands exactly on the date they name; counting hours lets the two disagree by
 * a day near the boundary.
 *
 * THE ZONE IS TENANT DATA and it is already loaded. TenantConfig.ianaTimezone
 * rides in on the read app/app/layout.tsx already makes for branding
 * (lib/tenant-branding.ts includes the whole config row), so this costs no
 * query. Signup makes the customer choose a real zone and validates it
 * (lib/signup/policy.ts), and the column defaults to "UTC", so a trialing
 * workspace always has one. A zone string Intl cannot parse still falls back
 * to UTC rather than throwing inside a layout.
 *
 * A DATE ALREADY PAST RETURNS null, not 0. An expired trial that is still
 * TRIALING is a real, if short-lived, state: app/api/cron/trial-expiry sweeps
 * once a day, so a workspace sits past its end date until that night's run
 * suspends it. Through that window 0 would print "Free trial ends today" on a
 * trial that already ended. Returning null drops the banner back to the plain
 * "Free trial" line, which claims nothing about a clock this function cannot
 * speak for. It is the rule the settings card already applies to the date it
 * prints (components/admin/BillingSettings.tsx): a missing fact beats a wrong
 * one.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_TIME_ZONE = "UTC";

// One formatter per zone, like lib/dates.ts: constructing an Intl formatter is
// not free and this runs on every authenticated page render.
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = dayFormatters.get(timeZone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    // en-CA renders the YYYY-MM-DD shape this parses back.
    formatter = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone,
    });
  } catch {
    // An unparseable zone is bad data, not a reason to 500 the whole shell.
    // Guarded against recursing on itself: the fallback is built inline, so a
    // hypothetical engine that rejected "UTC" would still terminate.
    formatter =
      timeZone === FALLBACK_TIME_ZONE
        ? new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          })
        : dayFormatter(FALLBACK_TIME_ZONE);
  }
  dayFormatters.set(timeZone, formatter);
  return formatter;
}

/**
 * The calendar date an instant falls on in `timeZone`, as a day number.
 *
 * Normalised to UTC midnight before it becomes a number, so subtracting two of
 * these counts DATES and never hours. That is what makes the result immune to
 * daylight saving: the 23-hour day a zone loses in spring is still one date.
 */
function calendarDay(instant: Date, timeZone: string): number | null {
  const ms = instant.getTime();
  if (Number.isNaN(ms)) return null;
  const [year, month, day] = dayFormatter(timeZone)
    .format(instant)
    .split("-")
    .map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

export function trialDaysLeft(
  trialEndsAt: Date | null | undefined,
  now: Date,
  timeZone: string,
): number | null {
  if (!trialEndsAt) return null;

  const endsOn = calendarDay(trialEndsAt, timeZone);
  const today = calendarDay(now, timeZone);
  if (endsOn === null || today === null) return null;

  const daysLeft = endsOn - today;
  // Past the end date: say nothing about the clock rather than something wrong.
  return daysLeft < 0 ? null : daysLeft;
}

/**
 * Has the trial's end DATE fully passed on the workspace's own calendar?
 *
 * This is the suspension boundary, and it lives here rather than in
 * lib/billing/trial-expiry.ts so that it cannot disagree with the banner
 * directly above it. Both answers now come from one `calendarDay` in one
 * zone, which is the only way to guarantee the product never suspends a
 * workspace whose shell is still printing "Free trial ends today".
 *
 * The relation is exact: this returns true precisely when trialDaysLeft()
 * returns null for a trial that HAS an end date, because both are the same
 * `endsOn < today` comparison. A workspace on its last day reads 0 there and
 * false here, so it keeps writing for the whole of that date in its own zone.
 *
 * FAIL CLOSED, TOWARD THE CUSTOMER. Every uncertain input returns false: no
 * end date, an invalid date, a zone Intl cannot parse. Suspension is the
 * destructive direction (it takes editing, AI, and sending away), so bad
 * data must leave a workspace running and let a human notice, never lock it
 * out. The caller reports what it skipped and why.
 */
export function trialEndDatePassed(
  trialEndsAt: Date | null | undefined,
  now: Date,
  timeZone: string,
): boolean {
  if (!trialEndsAt) return false;

  const endsOn = calendarDay(trialEndsAt, timeZone);
  const today = calendarDay(now, timeZone);
  if (endsOn === null || today === null) return false;

  return today > endsOn;
}
