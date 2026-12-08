/**
 * Four writes on the rate catalog carried the comment `// silent` where their
 * failure branch should have been, on the numbers every estimate is priced
 * from.
 *
 *   saveEdit is the one that reaches a client. It ran setEditingCell(null)
 *   whether or not the PUT succeeded, so a refused rate edit closed the cell
 *   and drew the OLD rate back in its place. The producer types 1200, sees
 *   950, and either types it again or does not look. The estimate goes out at
 *   950.
 *
 *   toggleActive refusing in silence is how a rate the producer retired goes
 *   on offering itself to every new estimate.
 *
 *   saveNewItem and saveStarterRate dropped the row and cleared nothing, so
 *   the item simply never appeared. saveStarterRate is worse than it looks:
 *   starter rows disappear from the list once the item exists, so a refused
 *   one reads exactly like a priced one, and the workspace finishes
 *   onboarding with a gap it was shown no reason to look for.
 *
 * THE READ IS WORSE THAN ALL FOUR
 *
 * fetchCatalog resolved a failed request to `[]`, and `items.length === 0` is
 * how this page decides a workspace is brand new. A production with three
 * hundred priced rates whose read 500s was shown the first-run intro and the
 * whole starter list, offering to create lines it already has. Pricing one
 * from there writes a duplicate rate into a live catalog.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/app/estimates/catalog/CatalogManager.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
const REPORTS = /attemptWrite\(|setWriteError|readApiError/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = (?:async|useCallback)|function )\s?)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a rate that did not save says so", () => {
  test("no handler writes without being able to report a refusal", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(writers.length >= 4, `expected the write handlers, found ${writers.length}`);

    const silent = writers.filter((h) => !REPORTS.test(h.body)).map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}`,
    );
  });

  test("nothing in this file is deliberately silent any more", () => {
    // The defect was documented in place, four times over. Line-anchored, so
    // the sentence explaining it in the file's own comment does not count.
    assert.doesNotMatch(source, /\n\s*\/\/ silent\s*\n/);
  });

  test("a refused rate edit leaves the cell open holding the typed number", () => {
    const save = handlers().find((h) => h.name === "saveEdit");
    assert.ok(save, "saveEdit must still exist");
    // setEditingCell(null) has to sit after the guard. Ahead of it, the old
    // rate replaces the typed one on screen and the refusal reads as a save.
    const guard = save.body.indexOf("if (!res)");
    const close = save.body.indexOf("setEditingCell(null)", guard);
    assert.ok(guard !== -1, "saveEdit must return early on a refusal");
    assert.ok(
      close > guard,
      "closing the cell before the guard is what made a refused edit look saved",
    );
    // The early-return path must not close it either.
    const failureBranch = /if \(!res\) \{[\s\S]*?return;\s*\}/.exec(save.body)?.[0];
    assert.ok(failureBranch, "the refusal must be an early return");
    assert.doesNotMatch(failureBranch, /setEditingCell\(null\)/);
  });

  test("a refused create keeps the form the producer filled in", () => {
    const create = handlers().find((h) => h.name === "saveNewItem");
    assert.ok(create, "saveNewItem must still exist");
    const guard = create.body.indexOf("if (!res) return;");
    const clear = create.body.indexOf("setNewItem(null)", guard);
    assert.ok(guard !== -1 && clear > guard, "the form must survive a refusal");
  });

  test("a failed read is never mistaken for a new workspace", () => {
    // This is the assertion that matters most. catalogIsEmpty drives the
    // first-run intro and the starter list; both must be unreachable while
    // the read is failing, or the page offers to create rates that exist.
    assert.match(source, /const \[loadError, setLoadError\]/);
    assert.match(
      source,
      /\) : loadError \? \(/,
      "the load failure needs its own branch, ahead of the catalog body",
    );

    const intro = /\{catalogIsEmpty && [^\n]*\n?\s*<FirstRunIntro/.exec(source);
    assert.ok(intro, "the first-run intro must still be gated on catalogIsEmpty");
    // It sits inside the non-error branch, so reaching it at all means the
    // read answered. Assert the branch order rather than a second flag.
    assert.ok(
      source.indexOf(") : loadError ? (") < intro.index,
      "the first-run intro must sit after the loadError branch",
    );
  });

  test("the read helper keeps its catch out of the effect's tick", () => {
    // fetch() can throw in the same tick the effect calls fetchCatalog, and a
    // setState on that path is exactly what react-hooks/set-state-in-effect
    // flags. The catch lives in readCatalog, which returns the message.
    const reader = /async function readCatalog[\s\S]*?\n}/.exec(source)?.[0];
    assert.ok(reader, "readCatalog must still exist");
    assert.match(reader, /catch \(err\)/);
    assert.doesNotMatch(reader, /setLoadError|setItems/, "the helper must not setState");
  });
});
