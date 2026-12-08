/**
 * Five writes on the call sheet detail page answered a refusal with nothing.
 *
 * Two of its seven write handlers already reported, through `setImportResult`
 * and `setSendResult`. The other five branched on `res.ok` with no else:
 *
 *   saveTime is the one that matters. It ran `setEditingId(null)` on BOTH
 *   paths, so a refused call-time edit closed the inline editor and drew the
 *   OLD time back in its place. The producer sees a field they just changed
 *   showing its previous value and no message, on the single field that
 *   decides when crew arrive. It now leaves the editor open holding what they
 *   typed, which is the only state that does not lie.
 *
 *   handleDelete had already put a dialog in front of the producer saying the
 *   call sheet and all its crew calls would go and could not be brought back,
 *   and they agreed to it. Answering that with silence is the one outcome they
 *   cannot read: nothing moved, nothing is gone, nothing said why.
 *
 *   handleAddCrew, handleCrewSelectMultiple and handleRemoveCrew each left the
 *   crew list exactly as it was.
 *
 * Guard is file-level, so a write handler added later is covered without
 * anyone remembering this file exists. `setImportResult` and `setSendResult`
 * count as reporting, because they are.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE =
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

const MUTATING = /method:\s*"(?:POST|PATCH|PUT|DELETE)"/;
/** Every way a handler in this file tells the producer the request failed. */
const REPORTS = /setCrewError|setDeleteError|setImportResult|setSendResult|setError/;

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|const \w+ = async|function )\s)/)
    .map((body) => ({
      name: /(?:async function|function|const)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a call sheet write that is refused says so", () => {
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

  test("a refused call time leaves the editor open", () => {
    const saveTime = handlers().find((h) => h.name === "saveTime");
    assert.ok(saveTime, "saveTime must still exist");

    // The defect was ORDER, not a missing message: setEditingId(null) ran
    // unconditionally, so even with an error added the old time would still
    // have replaced the typed one on screen.
    const failureBranch = /if \(!res\.ok\) \{[\s\S]*?return;\s*\}/.exec(saveTime.body)?.[0];
    assert.ok(failureBranch, "saveTime must return early on a refusal");
    assert.doesNotMatch(
      failureBranch,
      /setEditingId\(null\)/,
      "closing the editor on a refusal is what made the old time look saved",
    );
    assert.match(saveTime.body, /setCrewError\(/);
  });

  test("a refused delete answers the dialog the producer already agreed to", () => {
    const remove = handlers().find((h) => h.name === "handleDelete");
    assert.ok(remove, "handleDelete must still exist");
    assert.match(remove.body, /setDeleteError\(/);
    assert.doesNotMatch(
      remove.body,
      /if \(res\.ok\) \{\s*router\.push/,
      "the ok-only branch is the shape that swallowed the refusal",
    );
  });

  test("both new messages reach a rendered slot", () => {
    // State nobody draws is the same silence with extra steps.
    assert.match(source, /\{crewError && \(/);
    assert.match(source, /\{deleteError && \(/);
    assert.equal(
      (source.match(/role="alert"/g) ?? []).length >= 1,
      true,
      "the crew notice is an alert, since it appears after an action",
    );
  });
});
