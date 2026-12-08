import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { contradictedHandlers } from "../../scripts/lib/clone-note-claims.mjs";

/**
 * The note on the project-file route said "PATCH is trimmed entirely (Next
 * returns 405); it restores verbatim with module 6." Module 6 landed. PATCH
 * was exported eleven lines below that sentence and the Files tab had been
 * calling it for weeks, so the proposal source/asset mapping worked while its
 * own file said it could not. Nobody re-read the note, which is the point: a
 * missing feature gets found, a documented reason for its absence reads as
 * settled.
 *
 * check:clone-notes already refused a note that denies a schema column. This
 * is the same refusal for a handler. The predicate is all regex, so the cases
 * that must NOT fire matter as much as the one that must.
 */

const EXPORTS_PATCH = `
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
`;

test("the original note is caught", () => {
  const note = `
  // CLONE-NOTE (module 6 deferred): the donor's PATCH handler exists solely to
  // set proposal-role directives on a file's notes. That lib and the proposal
  // surface belong to the Documents module and are not in the twin, so PATCH is
  // trimmed entirely (Next returns 405); it restores verbatim with module 6.
  `;
  assert.deepEqual(contradictedHandlers(note, EXPORTS_PATCH), ["PATCH"]);
});

test("a note about a handler that really is gone stays quiet", () => {
  const note = "// CLONE-NOTE: DELETE is trimmed; the donor hard-deletes.";
  assert.deepEqual(contradictedHandlers(note, EXPORTS_PATCH), []);
});

test("a note that already withdrew its own claim stays quiet", () => {
  // Past tense is how a correction reads. Failing it would push the next
  // person to delete the history instead of recording it.
  const note = `
  // CLONE-NOTE: this note used to say PATCH was trimmed and Next returned 405.
  // Module 6 landed and PATCH is exported below.
  `;
  assert.deepEqual(contradictedHandlers(note, EXPORTS_PATCH), []);
});

test("a claim cannot reach across a sentence to find a method", () => {
  // The first version of this check fired on DELETE here, because "405"
  // appeared somewhere in the paragraph and so did the word DELETE.
  const note = `
  // CLONE-NOTE: the donor's proposal surface returns 405 in the twin.
  // DELETE below is the donor's.
  `;
  const source = `${EXPORTS_PATCH}\nexport const DELETE = withTenantRoute(DELETE_inner);\n`;
  assert.deepEqual(contradictedHandlers(note, source), []);
});

test("the phrasings a note actually uses are all covered", () => {
  const source = "export async function POST(request: Request) {}\n";
  for (const claim of [
    "POST is trimmed",
    "POST is removed",
    "POST is omitted",
    "POST is absent",
    "POST is not implemented",
    "POST is not exported",
    "POST is not wired",
    "POST returns 405",
    "POST returns a 405",
  ]) {
    assert.deepEqual(
      contradictedHandlers(`// CLONE-NOTE: ${claim} in the twin.`, source),
      ["POST"],
      claim,
    );
  }
  // A method the file does not export is not this check's business, however
  // the note phrases it.
  assert.deepEqual(
    contradictedHandlers("// CLONE-NOTE: PUT is trimmed.", source),
    [],
  );
});

test("the gate wires the predicate in and reports both contradiction shapes", () => {
  const gate = readFileSync("scripts/check-clone-note-ledger.mjs", "utf8");
  assert.match(gate, /contradictedHandlers\(block\.text, text\)/);
  assert.match(gate, /A CLONE-NOTE contradicts the code it sits on/);
});
