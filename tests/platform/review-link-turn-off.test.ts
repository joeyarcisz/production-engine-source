/**
 * Turning off a client review link asks first and says when it did not happen.
 *
 * "Turn off" on a live review link is the revoke: the client's /review/[token]
 * URL stops opening the cut. It fired on a single click with no confirm, and a
 * refusal showed "The link could not be updated." in a toast that vanished, so
 * a producer could walk away believing a live link was off. It now confirms
 * like every other share revoke, and a refusal leaves REVOKE_FAILED under the
 * link's row until the next attempt.
 *
 * The dialog's links load in an effect, so a static render never reaches the
 * row. These checks read the source, like budget-share-revoke.test.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { REVOKE_FAILED } from "../../app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

const ROOT = process.cwd();
const client = readFileSync(
  path.join(ROOT, "app/app/production/projects/[id]/review/[deliverableId]/TeamReviewClient.tsx"),
  "utf8",
);

function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `missing ${JSON.stringify(start)}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to >= 0, `missing ${JSON.stringify(end)} after ${JSON.stringify(start)}`);
  return source.slice(from, to);
}

const handler = between(client, "async function turnOffLink(", "\n  }\n");

test("Turn off asks before it sends anything", () => {
  const asked = handler.indexOf("confirm(");
  const sent = handler.indexOf("await fetch(");
  assert.ok(asked >= 0, "turnOffLink must confirm");
  assert.ok(sent > asked, "the PATCH must come after the confirm");
  assert.match(handler.slice(asked, sent), /\)\)\s*\{\s*return;\s*\}/, "declining must return first");
  assert.match(handler, /The URL will stop working immediately/);
  assert.match(handler, /method: "PATCH"/);
  assert.match(handler, /JSON\.stringify\(\{ revoke: true \}\)/);
});

test("the live link's Turn off button goes through the confirmed handler", () => {
  assert.match(client, /onClick=\{\(\) => void turnOffLink\(link\.id\)\}/);
  assert.doesNotMatch(client, /patchLink\(link\.id, \{ revoke: true \}/);
});

test("a refused or failed turn-off says the link is still live, under its row", () => {
  assert.match(
    client,
    /import \{ REVOKE_FAILED \} from "@\/app\/app\/production\/projects\/\[id\]\/book\/ClosedJobLinkRevokes";/,
  );
  // Both the non-ok answer and the thrown request have to say it.
  assert.equal((handler.match(/setTurnOffFailure\(\{ id: linkId, message: REVOKE_FAILED \}\)/g) ?? []).length, 2);
  const slot = between(client, "{turnOffFailure?.id === link.id && (", ")}");
  assert.match(slot, /role="alert"/);
  assert.match(slot, /\{turnOffFailure\.message\}/);
  assert.equal(
    REVOKE_FAILED,
    "The link was not revoked and is still live. Anyone holding the URL can still open it.",
  );
});
