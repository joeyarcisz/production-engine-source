/**
 * Tolerant Zod pieces for AI tool inputs.
 *
 * A tool input is ONE object carrying an entire generated artifact. Zod
 * validates it whole, so a single out-of-vocabulary value fails the whole
 * object, the AI SDK emits `tool-input-error`, the part never reaches
 * `input-available`, and a multi-minute run is thrown away with nothing saved.
 * The scope engine hit exactly that: the model wrote `paid_social` for a
 * deliverable platform outside `DELIVERABLE_PLATFORMS`, and a finished packet
 * with every other field intact was discarded.
 *
 * These helpers normalize instead of reject. Use them for any enum or count
 * inside a tool input where a near-miss should degrade rather than destroy the
 * run. Do NOT use them where a wrong value would be worse than no value: a
 * money amount, an identifier, or anything the producer would not catch on
 * review.
 *
 * MODEL-FACING SCHEMA. The AI SDK converts these with `io: "input"`
 * (@ai-sdk/provider-utils, zod4Schema), which is why the two helpers are built
 * differently:
 *
 *  - `tolerantEnum` keeps the full enum list in the JSON Schema and adds a
 *    documented `default`, so the model still learns the vocabulary. The cost
 *    is that the field leaves `required`; that is safe precisely because an
 *    omitted value lands on the fallback instead of failing.
 *  - `tolerantInt` keeps the field in `required`, because a silently defaulted
 *    count (versions, shoot days) is a fabricated production fact that feeds
 *    downstream money. It only widens the accepted type from integer to
 *    number and rounds, which is what actually broke ("days: 0.5").
 *
 * Covered by tests/platform/scope-engine-tool-tolerance.test.ts.
 */
import { z } from "zod";

/** "Paid Social" / "paid-social" / " PAID_SOCIAL " all normalize to "paid_social". */
export function normalizeEnumToken(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/**
 * An enum that accepts near-miss spellings and sends anything it does not
 * recognize (including a missing value) to `fallback`, so one unknown token
 * cannot discard the artifact.
 */
export function tolerantEnum<const T extends readonly [string, ...string[]]>(
  values: T,
  fallback: T[number],
) {
  const allowed = new Set<string>(values);
  return z
    .preprocess((raw) => {
      const token = normalizeEnumToken(raw);
      return typeof token === "string" && allowed.has(token) ? token : fallback;
    }, z.enum(values))
    .catch(fallback);
}

/**
 * A count that rounds a fractional number instead of rejecting it. `min`
 * guards counts that are meaningless at zero (versions, shoot days).
 *
 * Deliberately still rejects a missing or non-numeric value: the producer
 * should see a failed run rather than a quietly invented count.
 */
export function tolerantInt(options: { min?: number } = {}) {
  const { min } = options;
  return z
    .number()
    .transform((raw) => {
      const rounded = Math.round(raw);
      return min != null ? Math.max(min, rounded) : rounded;
    })
    .pipe(z.number().int());
}

/**
 * A positional label (scenario A/B/C) carries order, not category, so there is
 * no honest fallback value. Normalize the spellings the model actually reaches
 * for ("Scenario B", "b") and let anything genuinely unrecognizable still fail.
 */
export function tolerantPositionalLabel<
  const T extends readonly [string, ...string[]],
>(values: T) {
  const pattern = new RegExp(`\\b(${values.join("|")})\\b|^(${values.join("|")})`);
  return z
    .string()
    .transform((raw) => {
      const match = raw.trim().toUpperCase().match(pattern);
      return match ? (match[1] ?? match[2]) : raw;
    })
    .pipe(z.enum(values));
}
