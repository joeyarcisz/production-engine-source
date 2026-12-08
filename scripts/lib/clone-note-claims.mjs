/**
 * Does a CLONE-NOTE claim a handler is gone that the file still exports?
 *
 * Its own module so the shape of the claim can be tested directly. The gate
 * that uses it (scripts/check-clone-note-ledger.mjs) reads the repo and exits,
 * which makes it awkward to import, and this predicate is all regex: exactly
 * the thing worth pinning with cases rather than trusting on sight.
 *
 * The note on app/api/production/projects/[id]/files/[fileId]/route.ts read
 * "PATCH is trimmed entirely (Next returns 405); it restores verbatim with
 * module 6". Module 6 landed, PATCH was exported eleven lines below that
 * sentence, and the Files tab had been calling it for weeks. Nobody re-read
 * the note, because a documented reason for an absence reads as settled.
 */

/** Present-tense ways a note says a handler is not there. */
const TRIMMED_CLAIM = [
  String.raw`(?:is|are)\s+(?:currently\s+)?(?:trimmed|removed|omitted|absent|gone)`,
  String.raw`(?:is|are)\s+not\s+(?:implemented|exported|present|here|wired)`,
  String.raw`returns?\s+(?:a\s+)?405`,
].join("|");

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

/**
 * The methods `noteText` says are gone that `fileText` exports.
 *
 * Deliberately narrow in two directions. The claim must sit in the same clause
 * as the method name, so a stray "405" in a paragraph that also mentions DELETE
 * is not a violation. And it must be present tense: past tense is how a note
 * records its own withdrawal ("this note used to say PATCH was trimmed"),
 * which is the outcome this check wants rather than a thing to fail.
 */
export function contradictedHandlers(noteText, fileText) {
  const flat = noteText.replace(/\s+/g, " ");
  return HTTP_METHODS.filter((method) => {
    const claim = new RegExp(
      `\\b${method}\\b[^.;]{0,50}?(?:${TRIMMED_CLAIM})`,
      "i",
    );
    if (!claim.test(flat)) return false;
    const exported = new RegExp(
      `^export\\s+(?:const|async function|function)\\s+${method}\\b`,
      "m",
    );
    return exported.test(fileText);
  });
}
