import { z } from "zod";
import { dayBoundaryInZone } from "@/lib/dates";

const dateOnlyInputPattern = /^\d{4}-\d{2}-\d{2}$/;
const dateOnlyInputSchema = z
  .string()
  .regex(dateOnlyInputPattern, "Expected YYYY-MM-DD date");

export const adminDateInputSchema = z.union([z.string().datetime(), dateOnlyInputSchema]);

export function normalizeAdminDateInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalized = dateOnlyInputPattern.test(value)
    ? `${value}T00:00:00.000Z`
    : value;
  return new Date(normalized);
}

/**
 * normalizeAdminDateInput for a value that is an instant shown in the
 * workspace's zone, such as a rights window's start and end.
 *
 * A full ISO datetime is already an instant and passes through unchanged. A
 * bare YYYY-MM-DD names a day in the workspace, so it becomes that day's
 * first (`"start"`) or last (`"end"`) instant in `timeZone`, not UTC midnight,
 * which reads as the day before anywhere west of UTC.
 */
export function normalizeAdminDateInputInZone(
  value: string | null | undefined,
  boundary: "start" | "end",
  timeZone: string,
): Date | null {
  if (!value) return null;
  return dateOnlyInputPattern.test(value)
    ? dayBoundaryInZone(value, boundary, timeZone)
    : new Date(value);
}

/**
 * A date input's `value`, as YYYY-MM-DD, from either a Date or a stored string.
 *
 * Copied verbatim from GLM Admin, which the New Intake autofill needs to put an
 * extracted shoot date into a date field.
 *
 * NOTE: the donor's copy of this module is stricter than PE's above it. Its
 * `adminDateInputSchema` requires an offset on ISO datetimes, its date-only
 * schema refuses 2026-02-31, and its `normalizeAdminDateInput` returns null
 * rather than an Invalid Date. PE's looser versions are read by 23 API routes,
 * so tightening them is its own change with its own blast radius, not a rider
 * on a UI port. `toAdminDateInputValue` guards NaN itself so it is correct
 * either way.
 */
export function toAdminDateInputValue(
  value: string | Date | null | undefined,
): string {
  if (!value) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.valueOf()) ? "" : value.toISOString().slice(0, 10);
  }

  const date = normalizeAdminDateInput(value);
  return date && !Number.isNaN(date.valueOf())
    ? date.toISOString().slice(0, 10)
    : "";
}
