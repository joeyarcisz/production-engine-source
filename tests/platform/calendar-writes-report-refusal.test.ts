/**
 * Two deletes on /app/production/calendar threw away the server's answer.
 *
 * Every other write in this file already reported a refusal through the panel's
 * own `setError`. These two did not:
 *
 *   DELETE an event. `if (res.ok) onDeleted();` and no else. A delete the
 *   server turned down left the panel open, the event still listed, and no
 *   message anywhere. Identical, from the producer's side, to a button that
 *   never fired.
 *
 *   DELETE a calendar source. The response was not even read. `onChanged()`
 *   then re-read the list and drew the source still sitting in it, which is
 *   the same picture as a click that missed.
 *
 * A silent refusal on a DELETE is worse than on a save, because the producer's
 * next move is to click it again, and the whole reason the first one failed is
 * usually still true.
 *
 * This guard is a file-level invariant rather than two pinned lines: any
 * handler in this client that writes has to be able to say the write did not
 * happen. The file already satisfied it in five of seven places, so the bar is
 * the file's own, not one imported from somewhere else.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const CLIENT = "app/app/production/calendar/CalendarPageClient.tsx";
const source = readFileSync(join(process.cwd(), CLIENT), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;

/**
 * Rough split into handler bodies at each function declaration. Rough is
 * enough: a handler that reports its failure inside a HELPER it calls would
 * read as a miss here, and there are none in this file. If one appears, the
 * fix is to name it, not to loosen the regex.
 */
function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = async|function )\s)/)
    .map((body) => ({
      name: /(?:async function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a calendar write that is refused says so", () => {
  test("every handler that writes can report that it did not", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(
      writers.length >= 7,
      `expected the file's write handlers, found ${writers.length}`,
    );

    const silent = writers
      .filter((h) => !/setError\(/.test(h.body))
      .map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}. ` +
        `A producer clicks, nothing changes, and nothing says why.`,
    );
  });

  test("neither delete discards the response any more", () => {
    // The event delete branched on res.ok with no else; the feed delete did not
    // bind the response at all. Both shapes are named here because both are
    // easy to reintroduce while still passing the sweep above.
    assert.doesNotMatch(source, /if \(res\.ok\) onDeleted\(\);/);
    assert.doesNotMatch(
      source,
      // Line-anchored: `const res = await fetch(...)` contains `await fetch(...)`,
      // so an unanchored pattern matches the fixed code too.
      /\n\s*await fetch\(`\/api\/production\/calendar\/feeds\/\$\{id\}`, \{ method: "DELETE" \}\)/,
      "the feed delete must bind its response, not fire and forget",
    );
    assert.match(source, /Failed to delete this event/);
    assert.match(source, /Failed to remove this calendar source/);
  });

  test("both messages reach a rendered error slot", () => {
    // setError is useless if the component never draws `error`. Four panels in
    // this file, four slots.
    const slots = [...source.matchAll(/\{error && </g)];
    assert.ok(
      slots.length >= 4,
      `expected an error slot per panel, found ${slots.length}`,
    );
  });
});
