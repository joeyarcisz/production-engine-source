/**
 * Three of this tab's ten writes had no failure branch at all.
 *
 * The other seven set linkError, which renders in three places: the two add
 * panels, and inside the expanded location row next to Save Project Use. Every
 * row action requires the row to be expanded, so those seven were already
 * being read. These three simply never spoke.
 *
 *   handleAddPhoto is the one that costs a real thing. It runs after the file
 *   has already reached blob storage, so only the record failed: the scout
 *   photo is uploaded, invisible, and the producer's next move is to upload it
 *   again. It now names the file and says it was uploaded but not attached,
 *   because "could not add photo" sends them straight back to the picker.
 *
 *   handleUnlink and handleDeletePhoto left the row exactly where it was.
 *   That is honest about the data and silent about the reason, so it reads as
 *   the button not having taken the click.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:const \w+ = useCallback|async function |function ))/)
    .map((body) => ({
      name: /(?:const|function)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a location change that is refused says so", () => {
  test("no handler writes without being able to report a refusal", () => {
    const writers = handlers().filter((h) => MUTATING.test(h.body));
    assert.ok(writers.length >= 10, `expected the write handlers, found ${writers.length}`);

    const silent = writers.filter((h) => !/setLinkError/.test(h.body)).map((h) => h.name);
    assert.deepEqual(
      silent,
      [],
      `these handlers write and cannot report a refusal: ${silent.join(", ")}`,
    );
  });

  test("linkError still renders where the row actions are", () => {
    // Three slots: the two add panels, and the expanded row. The third is the
    // one the handlers below depend on, since every row action requires the
    // row to be open. If it ever moves out of the expanded block, six
    // already-correct handlers go quiet without anyone touching them.
    assert.equal(
      (source.match(/\{linkError && <p className="text-sm text-red-400">/g) ?? []).length,
      3,
      "linkError needs its two panel slots and the expanded-row slot",
    );
    const expandedBlock = /\{isExpanded && \(([\s\S]*?)\n {18}\)\}/.exec(source)?.[1] ?? source;
    assert.match(
      expandedBlock,
      /\{linkError &&/,
      "the expanded row must keep its own slot, or row failures render nowhere",
    );
  });

  test("an uploaded photo that could not be attached says both things", () => {
    const add = handlers().find((h) => h.name === "handleAddPhoto");
    assert.ok(add, "handleAddPhoto must still exist");
    // The file IS in blob storage. Telling the producer only that it failed
    // sends them to upload it a second time.
    assert.match(add.body, /uploaded but could not be attached/);
    assert.match(add.body, /\$\{fileName\}/, "name the file, since several may be in flight");
    assert.match(add.body, /if \(!res\.ok\)/);
  });

  test("a refused unlink and a refused photo delete both return early", () => {
    for (const name of ["handleUnlink", "handleDeletePhoto"]) {
      const h = handlers().find((x) => x.name === name);
      assert.ok(h, `${name} must still exist`);
      const guard = h.body.indexOf("if (!res.ok)");
      const mutate = h.body.indexOf("setProjectLocations");
      assert.ok(guard !== -1, `${name} must check res.ok`);
      assert.ok(mutate > guard, `${name} must not drop the row before the guard`);
      assert.match(h.body, /return;/);
    }
  });
});
