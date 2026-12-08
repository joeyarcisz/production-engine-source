/**
 * The money input contract for estimate forms.
 *
 * Ported from GLM Admin `lib/money-input.ts` (donor commit 649f1551,
 * "fix(money): let producers enter cents anywhere in the admin"). The donor
 * analysis, verbatim in substance:
 *
 * An `<input type="number">` computes `stepMismatch` against a step base: the
 * `min` content attribute when present, otherwise the `value` content
 * attribute (which React keeps in sync with the controlled value on every
 * keystroke). That split produces two symptoms from one defect:
 *
 *   - No `min`: the step base becomes whatever the producer just typed, so
 *     `stepMismatch` is always false, the form submits, and a truncating
 *     parser destroys the cents. Silent data loss.
 *   - With `min`: the step base is 0 and the default step is 1, so any decimal
 *     fails validation, the form never submits, and nothing renders. Dead
 *     button.
 *
 * Both halves have to change together. `step="0.01"` alone turns a dead button
 * into silent truncation, which is worse. Swapping the parser alone leaves the
 * button dead.
 *
 * PE seam: the donor's destination columns are `Float` dollars. Here every
 * money column is integer `*Cents`, so `parseMoneyToCents` is the primary
 * entry point and the dollar-shaped helpers exist for in-flight UI state that
 * still carries the donor dollar domain.
 */

/**
 * Spread onto every money `<input>` in the estimate builder. Put the spread
 * FIRST so a component can still add `min`, `required`, `placeholder`, and
 * friends, but do not re-declare `step` or `inputMode` after it.
 */
export const MONEY_INPUT_PROPS = {
  type: "number",
  step: "0.01",
  inputMode: "decimal",
} as const;

/** Round a dollar amount to whole cents. Kills float drift like 18.749999. */
export function roundToCents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parse a producer-entered money field into dollars-with-cents.
 * Empty, whitespace, and non-numeric input return `null` rather than `NaN`.
 */
export function parseMoney(
  raw: string | number | null | undefined,
): number | null {
  if (raw === null || raw === undefined) return null;
  const text = typeof raw === "number" ? String(raw) : raw.trim();
  if (text === "") return null;
  const parsed = Number.parseFloat(text);
  if (!Number.isFinite(parsed)) return null;
  return roundToCents(parsed);
}

/**
 * `parseMoney` with a fallback for fields that cannot hold null.
 * Empty and non-numeric input both collapse to `fallback` (default 0).
 */
export function parseMoneyOr(
  raw: string | number | null | undefined,
  fallback = 0,
): number {
  const parsed = parseMoney(raw);
  return parsed === null ? fallback : parsed;
}

/**
 * Parse a money field straight into integer cents, for `*Cents Int` columns.
 * Returns `null` on empty or non-numeric input.
 */
export function parseMoneyToCents(
  raw: string | number | null | undefined,
): number | null {
  const dollars = parseMoney(raw);
  return dollars === null ? null : Math.round(dollars * 100);
}
