/**
 * Canonical money DISPLAY formatters.
 *
 * Both take DOLLARS (a `*Cents Int` column already divided by 100). Neither
 * divides. If you are holding cents, divide at the call site so the unit
 * conversion stays visible.
 *
 * Why this module exists: a bare `.toLocaleString()` defaults to
 * `maximumFractionDigits: 3` and `minimumFractionDigits: 0`, so it renders
 * 3063 as "3,063" and 1234.5 as "1,234.5". Neither is a dollar amount. This
 * module is the one place the decimal contract is decided.
 *
 * Note `lib/money-input.ts` is the WRITE boundary (parsing, parseMoneyToCents).
 * This is the READ boundary. They do not overlap.
 */

/**
 * Money in a totals or ledger context. Always two decimals.
 *
 *   formatUSD(3063)    -> "$3,063.00"
 *   formatUSD(1234.5)  -> "$1,234.50"
 *   formatUSD(-89.9)   -> "-$89.90"
 *   formatUSD(null)    -> ""
 *
 * Use for line totals, subtotals, tax, fees, and every money surface in the
 * app. The sign leads the `$` so a negative reads "-$89.90", not "$-89.90".
 */
export function formatUSD(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "";
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * A quoted rate or catalog price chip. Thousands separators always, cents only
 * when the amount actually has them, so a clean catalog stays clean.
 *
 *   formatRateUSD(897)     -> "$897"
 *   formatRateUSD(1200)    -> "$1,200"
 *   formatRateUSD(1234.5)  -> "$1,234.50"
 *   formatRateUSD(null)    -> ""
 *
 * Use ONLY for per-unit display prices ("$897/day" on a rental card). Anything
 * that participates in a totals stack uses `formatUSD` so the column aligns and
 * cents never silently vanish: totals carry ".00", rate chips do not.
 */
export function formatRateUSD(amount: number | null | undefined): string {
  if (amount == null || !Number.isFinite(amount)) return "";
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  // Round to the cent first so 1234.499999 does not claim to have cents.
  const hasCents = Math.round(abs * 100) % 100 !== 0;
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}
