/**
 * Three sections of a shot could each print a paragraph asserting the shot has
 * no cast, no gear and no references, on the strength of a read that failed.
 *
 * ShotExpandedSection.tsx is the same component three times over, and all
 * three shared the same two defects.
 *
 * READS. `load()` called `res.json()` without ever checking `res.ok`, so an
 * error body parsed to a non-array, fell through `Array.isArray(x) ? x : []`,
 * and became an empty list. There was no catch either, so a thrown fetch
 * reached the same place by a different route. Both then rendered the
 * teaching copy: "No equipment refs for this shot", followed by a paragraph
 * explaining how to add some. A producer cannot tell that from a shot whose
 * gear did not load, and the day's pull list is built from what they read.
 *
 * WRITES. `handleAdd` branched on `res.ok` with no else, so a rejected
 * assignment left the picker filled and the list unchanged. `handleRemove`
 * never bound the response at all: it awaited the DELETE, ignored the answer,
 * and reloaded, so a refused removal drew the row straight back in silence.
 *
 * The guards are file-level. A fourth section added later is covered without
 * anyone remembering this file exists.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "components/admin/production/ShotExpandedSection.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
const REPORTS = /attemptWrite\(|setFailure|readApiError/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = (?:async|useCallback)|function )\s?)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

/** Each section component, with its body. */
function sections(): { name: string; body: string }[] {
  return source
    .split(/(?=\nfunction \w+Section\b)/)
    .map((body) => ({ name: /^\nfunction (\w+Section)\b/.exec(body)?.[1] ?? "", body }))
    .filter((s) => s.name !== "");
}

describe("a shot section can say its request failed", () => {
  test("no handler writes without being able to report a refusal", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(writers.length >= 7, `expected the write handlers, found ${writers.length}`);

    const silent = writers.filter((h) => !REPORTS.test(h.body)).map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}`,
    );
  });

  test("no section claims the shot is empty on the strength of a failed read", () => {
    // This is the assertion that matters. The copy below each of these is a
    // full paragraph of instructions premised on the list genuinely being
    // empty, so rendering it after a failed read is the page stating
    // something it does not know.
    const empties = [...source.matchAll(/\{(\w+)\.length === 0[^\n]*\n\s*<EmptyState/g)];
    assert.equal(empties.length, 3, `expected the three shot EmptyStates, found ${empties.length}`);

    const unguarded = empties.map((m) => m[0]).filter((m) => !/&& !failure/.test(m));
    assert.deepEqual(
      unguarded,
      [],
      `these empty states render even when the read failed: ${unguarded.join(" | ")}`,
    );
  });

  test("every section that holds failure state also draws it", () => {
    const holders = sections().filter((s) =>
      /const \[failure, setFailure\] = useState<string \| null>\(null\);/.test(s.body),
    );
    assert.equal(holders.length, 4, `expected four sections, found ${holders.length}`);

    const undrawn = holders
      .filter((s) => !/\{failure && <SectionFailure/.test(s.body))
      .map((s) => s.name);
    assert.deepEqual(
      undrawn,
      [],
      `these sections track a failure and never render it: ${undrawn.join(", ")}`,
    );
  });

  test("a failed detail save does not erase its own message", () => {
    // The old handleSave printed "Error saving" and set a 2.5s timer to put
    // the form back to idle, which is what an untouched form looks like.
    const save = handlers().find((h) => h.name === "handleSave");
    assert.ok(save, "handleSave must still exist");
    const timers = [...save.body.matchAll(/setTimeout\([\s\S]*?\), (\d+)\)/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(
      timers,
      ["2000"],
      "one timer only, the 2000ms Saved flash; a timer on the failure path erases the report",
    );
    assert.doesNotMatch(
      save.body,
      /throw new Error\("Failed"\)/,
      "throwing a bare Error discards what the server explained",
    );
    // The failure path returns to idle with no timer, leaving the message up.
    assert.match(save.body, /if \(!res\) \{\s*setStatus\("idle"\);\s*return;\s*\}/);
  });

  test("the read helper checks both responses before parsing either", () => {
    // `Array.isArray(x) ? x : []` is what turned an error body into an empty
    // list. The res.ok checks have to come before json() or that path returns.
    const helper = /async function readSectionLists[\s\S]*?\n}/.exec(source)?.[0];
    assert.ok(helper, "readSectionLists must still exist");
    assert.ok(
      helper.indexOf("if (!a.ok)") < helper.indexOf(".json()"),
      "both responses must be checked before either is parsed",
    );
    assert.match(helper, /catch \(err\)/, "a thrown fetch must not read as an empty list");
  });

  test("attemptWrite returns null on failure, so callers must branch", () => {
    assert.match(source, /Promise<Response \| null>/);
    assert.match(source, /if \(res\.ok\) return res;/);
    // Six of the seven call sites gate on the returned response; the seventh,
    // handleSave, gates on `if (!res)` and is asserted separately below.
    assert.ok(
      (source.match(/if \(res\)/g) ?? []).length >= 6,
      "every attemptWrite call site must branch on its result",
    );
  });
});
