/**
 * Every write on a project's task board refetched the board to show its own
 * result, which is exactly why a refused one was invisible.
 *
 * The board comes back saying what it said before. The checkbox does not tick.
 * The task does not appear. The checklist item is not there. Nothing on the
 * page distinguishes "the server said no" from "the click missed", so the
 * producer's next move is to do it again, and whatever refused the first
 * attempt is usually still true.
 *
 * Three of the seven were worse than silent. handleAddChecklist,
 * handleToggleChecklist and handleDeleteChecklist never bound the response at
 * all: they awaited the fetch, ignored whatever came back, and called
 * fetchBoard() unconditionally. The refetch then drew the unchanged board and
 * the whole sequence looked like a completed write.
 *
 * handleSetupBoard is the one a producer meets first. It is the only control
 * on the empty-board screen, and its only feedback was its own label flipping
 * from "Setting up..." back to "Set Up Task Board".
 *
 * The read half of this file was fixed separately (#358): a failed board read
 * used to render the Tasks tab as literally nothing.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/app/production/projects/[id]/tasks/ProjectTasksClient.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
const REPORTS = /attempt\(|setWriteError|setLoadError|readApiError/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = (?:async|useCallback)|function )\s?)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a task board write that is refused says so", () => {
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

  test("no write refetches the board without checking what happened", () => {
    // The defect shape, verbatim: `await fetch(...); fetchBoard();`. A refetch
    // that runs regardless of the outcome makes a refusal look like a save.
    const refetchers = handlers().filter((h) => /fetchBoard\(\)/.test(h.body) && MUTATING.test(h.body));
    assert.ok(refetchers.length >= 6, `expected the refetching writers, found ${refetchers.length}`);

    const unguarded = refetchers
      .filter((h) => {
        const guard = h.body.indexOf("if (res)");
        return guard === -1 || guard > h.body.indexOf("fetchBoard()");
      })
      .map((h) => h.name);
    assert.deepEqual(
      unguarded,
      [],
      `these handlers refetch whether or not the write happened: ${unguarded.join(", ")}`,
    );
  });

  test("attempt returns null on failure, so callers must branch", () => {
    // Everything above rests on this. If attempt returned the Response
    // regardless, every `if (res)` would be permanently true and the file
    // would still read as converted.
    assert.match(source, /Promise<Response \| null>/);
    assert.match(source, /if \(res\.ok\) return res;/);
    assert.match(source, /return null;/);
  });

  test("a refused create keeps the title the producer typed", () => {
    const create = handlers().find((h) => h.name === "handleCreateTask");
    assert.ok(create, "handleCreateTask must still exist");
    // setNewTaskTitle("") belongs inside the success branch. Outside it, a
    // refusal throws away the only copy of what they wrote.
    assert.doesNotMatch(
      create.body,
      /setNewTaskTitle\(""\);[\s\S]*?if \(res\)/,
      "clearing the field before the branch discards the typed title on a refusal",
    );
    assert.match(create.body, /if \(res\) \{\s*setNewTaskTitle\(""\);/);
  });

  test("the message reaches both screens that can produce one", () => {
    // handleSetupBoard runs on the empty-board screen, which returns before
    // the main board renders. One state, two slots, or the setup failure is
    // written to a slot nobody is looking at.
    const slots = [...source.matchAll(/\{writeError && \(/g)];
    assert.equal(
      slots.length,
      2,
      "writeError needs a slot on the setup screen and on the board itself",
    );
    assert.equal((source.match(/role="alert"/g) ?? []).length, 2);
  });
});
