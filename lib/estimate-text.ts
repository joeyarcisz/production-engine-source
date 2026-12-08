/**
 * Text normalization for estimate copy that reaches a client.
 *
 * `.claude/rules/critical.md`: "No em dashes. Anywhere. Period." Nothing
 * enforced it on estimate titles or line-item names, and the estimate is the
 * most client-visible document GLM produces. 775 stored line-item names and 14
 * stored titles carry one today.
 *
 * En dashes and hyphens are explicitly allowed by the same rule, and GLM's own
 * accepted estimates already use a spaced en dash in exactly this position
 * ("Camera Operator - Event Day"), so the swap lands on the house pattern
 * without changing anyone's meaning.
 *
 * The two characters are built from code points rather than typed as literals:
 * __tests__/security/no-em-dashes.test.ts fails the build on a literal U+2014
 * anywhere under lib/, and this is the one module that has to match it.
 */

/** U+2014, the em dash. Not U+2013, the en dash, which is allowed. */
export const EM_DASH = String.fromCharCode(0x2014);

/** U+2013, the en dash. */
const EN_DASH = String.fromCharCode(0x2013);

const EM_DASH_WITH_PADDING = new RegExp(`\\s*${EM_DASH}\\s*`, "g");

/**
 * Replace em dashes in one line of client-facing estimate copy. A spaced em
 * dash becomes a spaced en dash; a tight one becomes a hyphen. Returns the
 * input unchanged when there is nothing to fix.
 */
export function sanitizeEstimateText<T extends string | null | undefined>(
  value: T,
): T {
  if (typeof value !== "string") return value;
  if (!value.includes(EM_DASH)) return value;
  return value.replace(EM_DASH_WITH_PADDING, (match) =>
    match.length > 1 ? ` ${EN_DASH} ` : "-",
  ) as T;
}

/** True when the string carries at least one em dash. */
export function hasEmDash(value: string | null | undefined): boolean {
  return typeof value === "string" && value.includes(EM_DASH);
}

