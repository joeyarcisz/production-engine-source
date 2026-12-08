/**
 * Twenty writes and six reads on the call sheet editor could all fail in
 * silence, and one of them decides whether crew eat.
 *
 * CallSheetEditorExtras.tsx is thirteen self-contained sections, each fetching
 * its own rows and running its own mutations. Not one of them could say a
 * request had failed. The shape repeated verbatim:
 *
 *   `if (res.ok) { ...; load(); }` with no else, so a refused write left the
 *   form filled, the row unchanged, and no message. On a DELETE that is worse
 *   than useless: the producer's next move is to click it again, and whatever
 *   refused the first attempt is usually still true.
 *
 *   `await fetch(..., { method: "DELETE" }); load();` with the response never
 *   bound at all. The row came back and nothing said why.
 *
 * The reads were the half that matters most. `if (res.ok) setRows(...)` leaves
 * `rows` empty when a read fails, and every one of these sections derives its
 * status badge from `rows.length`. A catering read that 500s therefore printed
 * the word "Empty" on a call sheet. Nobody reading that page can tell a day
 * with no meals from a day whose meal plan did not load, and the consequence
 * of guessing wrong is a crew that does not get fed.
 *
 * WHAT THIS GUARD CHECKS
 *
 *   1. No handler in the file writes without being able to report that the
 *      write did not happen. File-level, so a fourteenth section added later
 *      is covered by construction rather than by remembering.
 *   2. Every section holding the failure state renders it. State nobody draws
 *      is the same silence with extra steps.
 *   3. No status badge still says "Empty" on the strength of a read that
 *      failed.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE =
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
/** Any way a handler in this file can tell the producer the request failed. */
const REPORTS = /attempt\(|setError|setStatus\(|throw |ApiMessageError|readApiError/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = async|function |export function )\s)/)
    .map((body) => ({
      name:
        /(?:async function|export function|function|const)\s+(\w+)/.exec(body)?.[1] ??
        "(anonymous)",
      body,
    }));
}

/** Each exported section component, with its body. */
function sections(): { name: string; body: string }[] {
  return source
    .split(/(?=\nexport function )/)
    .map((body) => ({
      name: /export function\s+(\w+)/.exec(body)?.[1] ?? "",
      body,
    }))
    .filter((s) => s.name !== "");
}

describe("a call sheet section can say its request failed", () => {
  test("no handler writes without being able to report a refusal", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(
      writers.length >= 15,
      `expected the file's write handlers, found ${writers.length}`,
    );

    const silent = writers.filter((h) => !REPORTS.test(h.body)).map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}`,
    );
  });

  test("every section that holds failure state also draws it", () => {
    // Matches the CALL, not the declaration: the hook is defined inside the
    // chunk that starts at `export function SectionFrame`, which does not and
    // must not pass a failure to itself.
    const holders = sections().filter((s) =>
      /const \{ failure, attempt \} = useSectionFailure\(\);/.test(s.body),
    );
    assert.ok(
      holders.length >= 9,
      `expected the converted sections, found ${holders.length}`,
    );

    const undrawn = holders
      .filter((s) => !/failure=\{failure\}/.test(s.body))
      .map((s) => s.name);
    assert.deepEqual(
      undrawn,
      [],
      `these sections track a failure and never pass it to SectionFrame: ${undrawn.join(", ")}`,
    );
  });

  test("SectionFrame renders what it is handed", () => {
    // The prop is useless if the frame drops it, and nothing else in the file
    // would fail if it did.
    assert.match(source, /failure\?: string \| null;/);
    assert.match(source, /\{failure && \(/);
    assert.match(source, /role="alert"/);
  });

  test("no status badge claims Empty on the strength of a failed read", () => {
    const badges = [...source.matchAll(/const status = loading \? "Loading"[^\n]*/g)];
    assert.ok(badges.length >= 6, `expected the row-count badges, found ${badges.length}`);

    const lying = badges
      .map((hit) => hit[0])
      .filter((line) => !/failure \? "Not loaded"/.test(line));
    assert.deepEqual(
      lying,
      [],
      `these badges still resolve to "Empty" when the read failed: ${lying.join(" | ")}`,
    );
  });

  test("attempt returns null on failure, so callers must branch", () => {
    // The whole conversion rests on this: `const res = await attempt(...)`
    // followed by a truthiness check. If attempt ever returned the Response
    // regardless, every call site would go back to ignoring the result while
    // still passing the sweep above.
    assert.match(source, /Promise<Response \| null>/);
    assert.match(source, /if \(res\) setRows\(await res\.json\(\)\)/);
  });
});
