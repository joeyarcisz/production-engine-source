/**
 * Em-dash normalization for text the MODEL wrote.
 *
 * `npm run check:de-glm` bans the em dash in copy a customer reads, and it
 * scans source. Generated estimate text does not exist until runtime, so no
 * source gate can reach it, and the estimator emits em dashes freely: its own
 * prompt carries nineteen of them and the model mirrors the habit into the
 * line-item names it writes. Four of those reached a real budget in the
 * production database ("Camera Package \u2014 RED Komodo-X 6K or Sony FX9 + Cinema
 * Prime Set"), where they render on the estimate a client is shown.
 *
 * The prompt is deliberately NOT the fix. Its bytes are a benchmarked
 * artifact: ARM A is scored against a naked model on the same brief, so
 * editing the prompt for punctuation moves the thing being measured. The
 * output is normalized instead, at the same seam that already recomputes the
 * arithmetic.
 *
 * Only the em dash (U+2014) is touched. The en dash (U+2013) is left alone:
 * "August 18–19" and "$4,000–6,000" are correct, and rule 10 is about the
 * clause-breaking dash, not the range.
 */

// U+2014, the character this module exists to remove, spelled as an escape so
// the source carries no glyph of its own.
const EM_DASH = "\u2014";

/**
 * How a string is read, which decides the replacement.
 *
 * A line item's `name` is a label: "Camera Package \u2014 RED Komodo-X" is a title
 * followed by what it covers, and a colon is what that means. Prose is a
 * sentence, where the dash is a clause break or one half of a parenthetical
 * pair, and a comma is what that means. Using one rule for both produced
 * "Camera Package, RED Komodo-X 6K", which reads like a list of two items.
 */
export type GeneratedTextKind = "label" | "prose";

/** Punctuation that already does the dash's job, so the dash just goes. */
const TRAILING_PUNCTUATION = /[,:;.!?]$/;

/**
 * Replace em dashes in one generated string.
 *
 * Four shapes, because one substitution cannot cover them:
 *
 *   "Drone Add-On \u2014 DJI Mavic 4"        label, spaced   -> "Drone Add-On: DJI Mavic 4"
 *   "the fee \u2014 usually 22% \u2014 ..."  prose, spaced   -> "the fee, usually 22%, ..."
 *   "Dallas\u2014Fort Worth"                 tight, in-word  -> "Dallas-Fort Worth"
 *   "\u2014 see assumptions"                 leading         -> "see assumptions"
 *
 * A label takes the colon once. A second dash in the same label is a further
 * qualifier, not a second title, so it takes the comma: "Grip Package \u2014 1-ton
 * \u2014 half day" becomes "Grip Package: 1-ton, half day".
 *
 * A label that ALREADY carries a colon takes the comma too. Found on real
 * rows: "Camera Package \u2014 RED Komodo-X 6K: Camera body, owned gear bills at
 * package rate" is title, spec, then description, and promoting the dash gives
 * two colons in one line, which reads worse than the dash did.
 */
export function normalizeGeneratedDashes(
  text: string,
  kind: GeneratedTextKind,
): string {
  if (!text.includes(EM_DASH)) return text;

  // Tight between two word characters is a compound or a range, and only the
  // hyphen preserves the meaning. Done first so the spaced rules below never
  // see it.
  let out = text.replace(
    new RegExp(`(?<=[\\p{L}\\p{N}])${EM_DASH}(?=[\\p{L}\\p{N}])`, "gu"),
    "-",
  );

  let usedLabelColon = kind !== "label" || out.includes(":");
  let cursor = 0;
  let result = "";

  while (true) {
    const at = out.indexOf(EM_DASH, cursor);
    if (at === -1) break;

    const before = out.slice(cursor, at);
    const head = (result + before).trimEnd();

    // Nothing to attach to: a dash that opens the string carries no clause.
    if (head.length === 0) {
      result = "";
      cursor = at + EM_DASH.length;
      while (out[cursor] === " ") cursor += 1;
      continue;
    }

    result = head;
    if (!TRAILING_PUNCTUATION.test(head)) {
      result += usedLabelColon ? "," : ":";
      usedLabelColon = true;
    }
    result += " ";

    cursor = at + EM_DASH.length;
    while (out[cursor] === " ") cursor += 1;
  }

  out = result + out.slice(cursor);

  // A dash that ended the string leaves its own punctuation dangling.
  return out.replace(/[\s,:]+$/, "").replace(/[ \t]{2,}/g, " ").trim();
}

/** Same rules, applied to an optional string, preserving null and undefined. */
function normalizeOptional<T extends string | null | undefined>(
  value: T,
  kind: GeneratedTextKind,
): T {
  return (typeof value === "string"
    ? normalizeGeneratedDashes(value, kind)
    : value) as T;
}

/**
 * The text fields a generated line item carries, and how each reads.
 *
 * `category` is a zod enum and cannot hold one. The other four are free
 * strings the model fills: `name` and `department` are labels, `notes` and
 * `rateBasis` are written as prose ("DFW mid-market non-union").
 */
const LINE_TEXT_FIELDS = {
  name: "label",
  department: "label",
  notes: "prose",
  rateBasis: "prose",
} as const satisfies Record<string, GeneratedTextKind>;

/**
 * Normalize every text field on one generated line item, leaving fields the
 * caller's line does not carry untouched.
 *
 * Typed through the caller's own line type rather than a local one: the money
 * normalizers are generic over the estimate shape, and narrowing here would
 * drop `rateBasis` and `sourceClass` on the way through.
 */
export function normalizeGeneratedLineDashes<T extends object>(line: T): T {
  let changed = false;
  const patch: Record<string, string> = {};

  for (const [field, kind] of Object.entries(LINE_TEXT_FIELDS)) {
    const value = (line as Record<string, unknown>)[field];
    if (typeof value !== "string" || !value.includes(EM_DASH)) continue;
    patch[field] = normalizeGeneratedDashes(value, kind);
    changed = true;
  }

  return changed ? { ...line, ...patch } : line;
}

/** Prose helper for the surfaces that are plain string arrays. */
export function normalizeGeneratedProse(text: string): string {
  return normalizeGeneratedDashes(text, "prose");
}

export { normalizeOptional as normalizeOptionalGeneratedDashes };
