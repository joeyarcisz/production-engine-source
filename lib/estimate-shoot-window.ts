/**
 * The shoot window an estimate was priced against, formatted for the pages a
 * client reads.
 *
 * PE seam (C8 / date-only columns): `Estimate.shootStartDate` and
 * `shootEndDate` are DATE-ONLY values. Every write path funnels through
 * `normalizeAdminDateInput` (lib/admin-date-input.ts), which pins a
 * "YYYY-MM-DD" from an <input type="date"> to `T00:00:00.000Z`. The stored
 * instant is therefore midnight UTC standing in for a calendar day that has no
 * zone of its own.
 *
 * So these render in UTC, NOT in the tenant's wall-clock zone. That looks
 * backwards next to lib/tenant-timezone.ts, and it is the opposite of what a
 * real timestamp needs, so the reasoning matters:
 *
 *   A producer in any zone west of UTC types 2026-08-15. It stores as
 *   2026-08-15T00:00:00Z. Resolving that instant in the tenant's own zone
 *   lands on the evening of 2026-08-14 local, and the client is quoted a
 *   shoot window starting the day BEFORE the one the producer typed.
 *   Formatting it in UTC returns exactly the day that was typed, for every
 *   tenant, whichever side of UTC they sit on.
 *
 * The rule: a date-only column round-trips through UTC; an instant
 * (`clientRespondedAt`, `updatedAt`) is resolved through the tenant zone via
 * getTenantTimeZone(). Do not "fix" this to use the tenant zone without first
 * changing how the column is written.
 */

import { isoDayInZone } from "@/lib/dates";

export type EstimateDateInput = Date | string | null | undefined;

const shootDayFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const isoDayFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "UTC",
});

/** One date-only column as the calendar day it was entered as, or null. */
export function formatEstimateDateOnly(value: EstimateDateInput): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return shootDayFormatter.format(date);
}

/**
 * The client-facing shoot window label, or null when the estimate carries
 * neither date. A one-day shoot and a window whose ends resolve to the same
 * day both read as a single date rather than "Aug 15 to Aug 15".
 */
export function formatEstimateShootWindow(
  start: EstimateDateInput,
  end: EstimateDateInput,
): string | null {
  const startLabel = formatEstimateDateOnly(start);
  const endLabel = formatEstimateDateOnly(end);
  if (startLabel && endLabel && startLabel !== endLabel) {
    return `Shoot ${startLabel} to ${endLabel}`;
  }
  if (startLabel) return `Shoot Date ${startLabel}`;
  if (endLabel) return `Shoot By ${endLabel}`;
  return null;
}

/** The calendar day a date-only column stands for, as YYYY-MM-DD, or null. */
export function estimateDateOnlyIso(value: EstimateDateInput): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return isoDayFormatter.format(date);
}

/**
 * Whether a "valid until" day has passed.
 *
 * `validUntil` is a date-only column stored at midnight UTC (the rule at the
 * top of this file). Comparing that instant against `Date.now()` is what the
 * expiry checks used to do, and it closes the estimate at the START of the
 * named day in UTC, which for every tenant west of UTC is the EVENING BEFORE:
 * an estimate the portal prints as "Valid Until August 15" stopped accepting
 * an approval at 7pm on the 14th in Central time. The client sees a live
 * deadline and a refusal, and the producer loses the response.
 *
 * A day is not an instant. An estimate marked good through the 15th is good
 * for the whole of the 15th, so this compares day to day: the stored calendar
 * day against the calendar day it is *now* in the workspace's own zone. It
 * expires when the workspace's business day has moved past it, which is what
 * the producer meant when they typed the date and what the client reads.
 *
 * `timeZone` is the workspace zone. Public token surfaces must pass it (their
 * `withTenant({ tenantId })` re-entry carries none); anything running in a
 * stamped scope can omit it. Omitting it on an unstamped scope falls back to
 * UTC, which errs late by hours rather than early by a day.
 */
export function isEstimateDateOnlyExpired(
  validUntil: EstimateDateInput,
  options: { timeZone?: string; now?: Date } = {},
): boolean {
  const validThroughDay = estimateDateOnlyIso(validUntil);
  if (!validThroughDay) return false;
  const now = options.now ?? new Date();
  if (Number.isNaN(now.getTime())) return false;
  return validThroughDay < isoDayInZone(now, options.timeZone);
}
