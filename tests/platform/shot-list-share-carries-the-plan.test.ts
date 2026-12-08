/**
 * A shot list is a document you hand to the camera department, and the shared
 * copy at /sl/[token] is the only version a crew member without a login ever
 * sees.
 *
 * It used to print eight columns: number, description, notes, size, lens,
 * movement, angle, frame rate, and drop everything else the producer had
 * typed. The shot form collects Equipment ("e.g. Steadicam"), Lighting
 * ("e.g. Key + Fill") and a Storyboard Image; the expanded panel collects
 * Estimated Duration, Blocking Notes, Camera Placement and Lighting Plot
 * Notes. None of the seven reached the crew. The producer's own screen leads
 * with the storyboard frame.
 *
 * Rather than pin a hand-written list of columns, this derives the set from
 * the PATCH route, which is what actually defines a producer-editable field.
 * Add a column to the shot editor and forget the shared copy, and this fails.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PATCH_ROUTE = "app/api/production/shotlists/[id]/shots/[shotId]/route.ts";
const PUBLIC_PAGE = "app/sl/[token]/page.tsx";

const patchSource = readFileSync(PATCH_ROUTE, "utf8");
const pageSource = readFileSync(PUBLIC_PAGE, "utf8");

/**
 * Columns the editor writes that a shared shot list deliberately withholds.
 *
 * Every entry is a decision, not an oversight, so each carries its reason. The
 * ingest group is the important one: those columns are filled during and after
 * the shoot, on a document that goes out before it.
 */
const WITHHELD: Record<string, string> = {
  completed: "the producer's own progress tick, not part of the plan",
  sortOrder: "the ordering itself, already carried by the printed sequence",
  sourceLabel: "ingest: card and source naming, filled after the shoot",
  ingestNotes: "ingest: filled after the shoot",
  fileCount: "ingest: filled after the shoot",
  missingMedia: "ingest: filled after the shoot",
  ingestStatus: "ingest: filled after the shoot",
};

/** Every field name the shot PATCH route accepts from a producer. */
function editableShotFields(): string[] {
  const names = [
    ...patchSource.matchAll(/body\.([a-zA-Z][a-zA-Z0-9]*) !== undefined/g),
  ].map((m) => m[1]);
  const unique = [...new Set(names)].sort();
  assert.ok(
    unique.length >= 20,
    `parsed only ${unique.length} editable fields from ${PATCH_ROUTE}; the ` +
      "parse broke and every assertion below would pass vacuously",
  );
  return unique;
}

test("every field the shot editor saves reaches the shared shot list", () => {
  const missing = editableShotFields()
    .filter((f) => !(f in WITHHELD))
    .filter((f) => !new RegExp(`\\b${f}\\b`).test(pageSource));

  assert.deepEqual(
    missing,
    [],
    `${PUBLIC_PAGE} never reads ${missing.join(", ")}, so a producer can type ` +
      "those in, see them on their own screen, and hand the crew a copy " +
      `without them. Print the field, or add it to WITHHELD with a reason.`,
  );
});

test("the withheld list has not gone stale", () => {
  // An entry naming a column the editor no longer writes is a silent hole:
  // the exclusion outlives the field and would mask its replacement.
  const editable = new Set(editableShotFields());
  const stale = Object.keys(WITHHELD).filter((f) => !editable.has(f));
  assert.deepEqual(
    stale,
    [],
    `WITHHELD names ${stale.join(", ")}, which ${PATCH_ROUTE} no longer accepts`,
  );
});

test("the storyboard frame is sanitized before it reaches a public page", () => {
  // imageUrl is operator-supplied and this page is unauthenticated, so the
  // value goes through the same sanitizer the brand logo uses rather than
  // straight into src.
  assert.match(pageSource, /sanitizeHttpsUrl/);
  assert.match(pageSource, /sanitizeHttpsUrl\(shot\.imageUrl\)/);
  assert.doesNotMatch(
    pageSource,
    /src=\{shot\.imageUrl/,
    "the storyboard frame must not go into src unsanitized",
  );
});
