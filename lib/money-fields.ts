/**
 * Money + numeric validation helpers shared across admin write paths.
 *
 * Background: the form-validation audit (2026-05-18) found that 310 of 485
 * route.ts files take POST/PUT/PATCH bodies without parsing through Zod, and
 * the worst offenders silently let `unitRate = -25000` or `unitRate = "free"`
 * land in Prisma. Those values then flow into estimate totals that ship to
 * the client.
 *
 * This module is the parse boundary. Routes import a Zod field here (e.g.
 * `rateCents`, `positiveQuantity`) instead of pulling raw `body.x` directly.
 */
import { z } from "zod";

/** Outer bounds for any dollar amount in the system (signed cents). */
export const MAX_RATE_CENTS = 10_000_000_00; // $10M
export const MAX_FEE_CENTS = 10_000_000_00; // $10M

/**
 * Integer cents for a unit rate. PERCENT_OF_* rate types treat this field
 * as percent-points (e.g. 25 for 25%), so the negative bound is generous
 * to allow rebates while still catching fat-finger entries.
 */
export const rateCentsField = z
  .number()
  .int("Rate must be a whole number of cents")
  .min(-MAX_RATE_CENTS, `Rate cannot be less than -$${MAX_RATE_CENTS / 100}`)
  .max(MAX_RATE_CENTS, `Rate cannot exceed $${MAX_RATE_CENTS / 100}`);

/**
 * Fractional-dollar unit rate for the bulk line-item sync (PUT
 * /api/estimates/[id]). Same outer bounds as rateCentsField but applied to
 * the donor DOLLAR payload domain (percent points for PERCENT_* rate types)
 * and without .int(): the bulk payload legitimately carries fractional
 * dollars (e.g. 87.5). Rejects null / NaN / Infinity so a bad payload 400s
 * instead of silently zeroing stored rates.
 */
export const rateDollarsField = z
  .number({ message: "Rate must be a number" })
  .finite("Rate must be a finite number")
  .min(-MAX_RATE_CENTS / 100, `Rate cannot be less than -$${MAX_RATE_CENTS / 100}`)
  .max(MAX_RATE_CENTS / 100, `Rate cannot exceed $${MAX_RATE_CENTS / 100}`);

/** Non-negative integer quantity. Up to 9,999 to catch overflow inputs. */
export const positiveQuantityField = z
  .number()
  .finite()
  .min(0, "Quantity cannot be negative")
  .max(9_999, "Quantity cannot exceed 9,999");

/** Non-negative integer days. 365 max. */
export const positiveDaysField = z
  .number()
  .int("Days must be a whole number")
  .min(0, "Days cannot be negative")
  .max(365, "Days cannot exceed 365");

/**
 * Strict positive whole-dollar fee, used for talent / cast fees that get
 * converted to cents server-side. Accepts numbers or numeric strings (with
 * optional `$` and commas) so a paste from BlinkBid does not throw cryptic
 * Prisma errors; rejects negative, NaN, Infinity, and string garbage.
 */
export const positiveDollarsField = z.preprocess(
  (raw) => {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number") return raw;
    if (typeof raw === "string") {
      const cleaned = raw.replace(/[$,\s]/g, "");
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : raw;
    }
    return raw;
  },
  z
    .number({ message: "Fee must be a number" })
    .finite("Fee must be a finite number")
    .min(0, "Fee cannot be negative")
    .max(10_000_000, "Fee cannot exceed $10,000,000")
    .nullable(),
);

/**
 * Lenient self-reported rate, used ONLY for the public crew-profile day rate
 * and kit fee. Crew express rates loosely ("$750/day", "750 / day", "1,200");
 * this never hard-rejects (unlike the strict positiveDollarsField used for
 * talent/cast fees) so a crew member is never blocked from submitting their
 * contact info because a rate had a slash. It parses a leading dollar amount,
 * strips a trailing "/day"-style unit, and drops anything unparseable
 * ("negotiable", "DOE", "0x10", whitespace) to null rather than 0 or an error.
 */
export const lenientRateField = z.preprocess(
  (raw) => {
    if (raw == null || raw === "") return null;
    const s =
      typeof raw === "number"
        ? String(raw)
        : typeof raw === "string"
          ? raw
          : "";
    const cleaned = s
      .replace(/\s*(\/|per)?\s*day\s*$/i, "") // trailing "/day" / "per day"
      .replace(/[$,\s]/g, "");
    // Only a plain decimal is a real amount; "0x10"/"1e3"/"negotiable" -> null.
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n >= 0 ? n : null;
  },
  z.number().finite().min(0).max(10_000_000).nullable(),
);

/** Convert a validated positive-dollars number to integer cents. */
export function dollarsToCents(dollars: number | null): number | null {
  if (dollars == null) return null;
  return Math.round(dollars * 100);
}
