/**
 * The call sheet editor is the one page in the app that answered a refused
 * write with a confirmation instead of with silence.
 *
 * Every inline field on it blur-saves through `patchCallSheet`, which used to
 * check `res.ok` only to decide whether to apply the response, and said nothing
 * when the server refused. The header kept its "last saved 3 minutes ago" stamp
 * from the last save that DID land, and `handleSaveDraft` printed "Saved" on the
 * primary button unconditionally. A producer whose edit was rejected got told
 * twice that the sheet was current, then sent the old version to crew.
 *
 * These assertions hold the three pieces of the fix in place.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const CLIENT = join(
  ROOT,
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx",
);

const source = readFileSync(CLIENT, "utf8");

function block(startMarker: string): string {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `${startMarker} is gone from CallSheetDetailClient`);
  const end = source.indexOf("\n  const ", start + startMarker.length);
  return source.slice(start, end === -1 ? source.length : end);
}

test("patchCallSheet reports a refused save on both the non-ok and thrown paths", () => {
  const patch = block("const patchCallSheet =");

  assert.match(
    patch,
    /if \(!res\.ok\)[\s\S]{0,200}setSaveError\(\s*await readApiError\(/,
    "a PATCH the server refuses must put a sentence on screen, not just skip the state update",
  );
  assert.match(
    patch,
    /catch \(err\)[\s\S]{0,200}setSaveError\(loadFailureMessage\(/,
    "a PATCH that never reaches the server must say so too",
  );
  assert.match(
    patch,
    /setSaveError\(null\)/,
    "each attempt must clear the previous failure, or a stale sentence outlives the write it described",
  );
});

test("patchCallSheet only stamps 'last saved' after the server took the edit", () => {
  const patch = block("const patchCallSheet =");
  const refusal = patch.indexOf("if (!res.ok)");
  const stamp = patch.indexOf("setLastSaved(");

  assert.ok(refusal !== -1 && stamp !== -1);
  assert.ok(
    refusal < stamp,
    "the refusal branch must return before setLastSaved, or the header re-stamps on a failed write",
  );
});

test("Save Draft waits for the blur it just triggered before claiming success", () => {
  const handler = block("const handleSaveDraft =");

  assert.match(
    handler,
    /const pending = pendingPatch\.current;[\s\S]{0,200}await pending/,
    "handleSaveDraft blurs the active field, which starts a PATCH; it must await that PATCH",
  );

  const wait = handler.indexOf("await pending");
  const claim = handler.indexOf("setDraftSaved(true)");
  assert.ok(wait !== -1 && claim !== -1);
  assert.ok(
    wait < claim,
    "the button must not print 'Saved' before the save it started has answered",
  );
  assert.match(
    handler,
    /if \(pending && !\(await pending\)\) return;/,
    "a refused patch must stop the confirmation entirely, not just delay it",
  );
});

test("the in-flight patch promise is cleared once it settles", () => {
  const patch = block("const patchCallSheet =");
  assert.match(
    patch,
    /run\.finally\(\(\) => \{\s*if \(pendingPatch\.current === run\) pendingPatch\.current = null;/,
    "a settled promise left in the ref would let Save Draft read the verdict of a patch that finished minutes ago",
  );
});

test("cycleStatus reports when the status did not change", () => {
  const cycle = block("const cycleStatus =");

  assert.match(
    cycle,
    /if \(!res\.ok\)[\s\S]{0,300}setSaveError\(/,
    "the status badge must not stay on its old value in silence",
  );
  assert.match(
    cycle,
    /catch \(err\)[\s\S]{0,200}setSaveError\(loadFailureMessage\(/,
    "a status change that never reaches the server must say so",
  );
});

test("the save failure has a render slot with an alert role", () => {
  assert.match(
    source,
    /\{saveError && \(\s*<div\s+role="alert"/,
    "saveError must render; a state nobody paints is the same silence with more code",
  );
});

test("nothing on this page auto-clears a failure on a timer", () => {
  const timers = [...source.matchAll(/setTimeout\([^;]*?,\s*(\d+)\)/g)].map((m) => m[1]);

  assert.deepEqual(
    timers,
    ["2000"],
    "the only timer here may be the 2s 'Saved' flash; a failure that erases itself is a failure nobody read",
  );
});
