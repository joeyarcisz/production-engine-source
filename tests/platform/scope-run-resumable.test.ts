/**
 * A scope run the producer walked away from must be startable again.
 *
 * The generate route stamps `status: "analyzing"` on entry and only clears it
 * from its own outer catch. A closed tab or a navigation away skips that
 * catch entirely, so the brief parks at "analyzing" for good. The workspace
 * then gated its auto-fire on `status === "draft"`, which left the page's own
 * primary Shape-scope control doing nothing, permanently, with no way back.
 *
 * The route caps at maxDuration seconds, so an "analyzing" brief untouched for
 * longer than that has no run left in flight and is safe to start again.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  isScopeRunResumable,
  SCOPE_RUN_MAX_MS,
} from "../../lib/project-engine/lifecycle";

const NOW = new Date("2026-07-31T12:00:00.000Z");

function minutesAgo(n: number): Date {
  return new Date(NOW.getTime() - n * 60 * 1000);
}

test("a brief parked at analyzing past the run ceiling is resumable", () => {
  assert.equal(
    isScopeRunResumable(
      { status: "analyzing", hasScopeSnapshot: false, updatedAt: minutesAgo(30) },
      NOW,
    ),
    true,
  );
});

test("a run that could still be in flight is NOT resumable", () => {
  assert.equal(
    isScopeRunResumable(
      { status: "analyzing", hasScopeSnapshot: false, updatedAt: minutesAgo(2) },
      NOW,
    ),
    false,
    "Two minutes in, a real run may still be streaming. Restarting would " +
      "double-charge the model and race the commit.",
  );
});

test("the ceiling is the route's own maxDuration, not a guess", () => {
  const source = readFileSync(
    join(process.cwd(), "app", "api", "scope-engine", "briefs", "[id]", "generate", "route.ts"),
    "utf8",
  );
  const declared = source.match(/export const maxDuration\s*=\s*(\d+)/);
  assert.ok(declared, "the generate route must declare maxDuration");
  assert.equal(
    SCOPE_RUN_MAX_MS,
    Number(declared![1]) * 1000,
    "SCOPE_RUN_MAX_MS must track the route's maxDuration or the two drift apart",
  );
});

test("a brief that already produced a snapshot is not resumable", () => {
  assert.equal(
    isScopeRunResumable(
      { status: "analyzing", hasScopeSnapshot: true, updatedAt: minutesAgo(30) },
      NOW,
    ),
    false,
  );
});

test("only an analyzing brief resumes: draft auto-fires and ready is finished", () => {
  for (const status of ["draft", "ready", "promoted"]) {
    assert.equal(
      isScopeRunResumable(
        { status, hasScopeSnapshot: false, updatedAt: minutesAgo(30) },
        NOW,
      ),
      false,
      `${status} must not be treated as a stalled run`,
    );
  }
});

test("the generate route clears `analyzing` when the model stream itself fails", () => {
  const source = readFileSync(
    join(process.cwd(), "app", "api", "scope-engine", "briefs", "[id]", "generate", "route.ts"),
    "utf8",
  );
  // Slice the stream's onError handler exactly: the outer catch also resets
  // the status, and a loose search would pass on that one instead.
  const start = source.indexOf("onError: ({ error }) =>");
  const end = source.indexOf("onFinish:", start);
  assert.ok(start > -1 && end > start, "expected streamText onError before onFinish");
  const onError = source.slice(start, end);
  assert.ok(
    /status: "draft"/.test(onError),
    "The stream's own onError must reset the status. The outer catch never " +
      "runs once the response has started streaming, so without this the " +
      "brief stays at `analyzing` and the workspace never offers the run again.",
  );
});

test("the workspace hands the stalled state to the chat, and the chat acts on it", () => {
  const page = readFileSync(
    join(process.cwd(), "app", "app", "project-engine", "briefs", "[id]", "page.tsx"),
    "utf8",
  );
  assert.match(
    page,
    /isScopeRunResumable\(/,
    "the brief page must derive resumability server-side",
  );
  assert.match(page, /scopeRunResumable/, "and pass it into WorkspaceInitial");

  const workspace = readFileSync(
    join(process.cwd(), "components", "admin", "ProjectEngineWorkspace.tsx"),
    "utf8",
  );
  assert.match(
    workspace,
    /scopeRunResumable=\{recoveryRequested \|\| initial\.scopeRunResumable\}/,
    "the workspace forwards resumability after explicit recovery (browser fixture verifies the gate)",
  );

  const chat = readFileSync(
    join(process.cwd(), "components", "admin", "ScopeEngineChat.tsx"),
    "utf8",
  );
  assert.doesNotMatch(
    chat,
    /if \(briefStatus !== "draft"\) return;/,
    'The auto-fire must not gate on `status === "draft"` alone: that is what ' +
      "made a stalled brief permanently inert.",
  );
  assert.match(
    chat,
    /briefStatus === "draft" \|\| scopeRunResumable/,
    "a stalled analyzing brief must be allowed to run again",
  );
  assert.match(
    chat,
    /Start scope run/,
    "and a stalled brief must offer the producer an explicit control, not silence",
  );
});
