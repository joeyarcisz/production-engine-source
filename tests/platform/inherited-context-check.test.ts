/**
 * THE FORK CHECK'S OWN BEHAVIOUR, PINNED.
 *
 * Two of these tests exist because the obvious implementation was wrong. A
 * forked transcript does carry records stamped with another session's id, but
 * so does an ordinary one: `queue-operation` and `bridge-session` records are
 * written by whichever session enqueued the work. Reading the id off record 0
 * called 8 ordinary sessions forks for every real one, so only `user` and
 * `assistant` records are counted, and the parent has to still be writing.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { inspectTranscript } from "../../scripts/check-inherited-context.mjs";

const SELF = "11111111-1111-1111-1111-111111111111";
const PARENT = "22222222-2222-2222-2222-222222222222";

type Record = { type: string; sessionId: string };

/**
 * Build a projects root and inspect the session's own transcript.
 *
 * The parent is written to a SIBLING project directory by default, because
 * that is the real shape: forking a session gives it a new worktree, and a
 * transcript is filed under a directory named for the directory it ran in.
 * `parentAgeMinutes` backdates the parent's mtime; null leaves it absent.
 */
function run(
  records: Record[],
  { parentAgeMinutes = 0, beside = false }: { parentAgeMinutes?: number | null; beside?: boolean } = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), "inherited-"));
  try {
    const ownDir = path.join(root, "child-worktree");
    mkdirSync(ownDir, { recursive: true });
    const mine = path.join(ownDir, `${SELF}.jsonl`);
    writeFileSync(mine, records.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");

    if (parentAgeMinutes !== null) {
      const parentDir = beside ? ownDir : path.join(root, "parent-worktree");
      mkdirSync(parentDir, { recursive: true });
      const parent = path.join(parentDir, `${PARENT}.jsonl`);
      writeFileSync(parent, "{}\n", "utf8");
      const when = new Date(Date.now() - parentAgeMinutes * 60_000);
      utimesSync(parent, when, when);
    }

    return inspectTranscript(mine, SELF);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a session holding only its own records is not a fork", () => {
  const result = run([
    { type: "user", sessionId: SELF },
    { type: "assistant", sessionId: SELF },
  ]);
  assert.equal(result, null);
});

test("inherited conversation from a live session in another worktree is reported", () => {
  const result = run([
    { type: "user", sessionId: PARENT },
    { type: "assistant", sessionId: PARENT },
    { type: "assistant", sessionId: PARENT },
    { type: "user", sessionId: SELF },
  ]);
  assert.equal(result?.parentSessionId, PARENT);
  assert.equal(result?.records, 3);
  assert.equal(result?.own, 1);
  assert.equal(result?.parentLive, true);
});

test("bookkeeping records under another session are not inherited conversation", () => {
  const result = run([
    { type: "bridge-session", sessionId: PARENT },
    { type: "queue-operation", sessionId: PARENT },
    { type: "ai-title", sessionId: PARENT },
    { type: "user", sessionId: SELF },
  ]);
  assert.equal(result, null);
});

test("a parent transcript sitting beside this one is still found", () => {
  const result = run(
    [
      { type: "assistant", sessionId: PARENT },
      { type: "user", sessionId: SELF },
    ],
    { beside: true },
  );
  assert.equal(result?.parentLive, true);
});

test("a parent that stopped writing is a handoff, not a fork", () => {
  const result = run(
    [
      { type: "assistant", sessionId: PARENT },
      { type: "user", sessionId: SELF },
    ],
    { parentAgeMinutes: 90 },
  );
  assert.equal(result?.parentSessionId, PARENT);
  assert.equal(result?.parentLive, false);
});

test("a missing parent transcript is silence, not a crash", () => {
  const result = run(
    [
      { type: "assistant", sessionId: PARENT },
      { type: "user", sessionId: SELF },
    ],
    { parentAgeMinutes: null },
  );
  assert.equal(result?.idleMs, null);
  assert.equal(result?.parentLive, false);
});

test("the scan is bounded, and the inherited prefix is still seen", () => {
  const root = mkdtempSync(path.join(tmpdir(), "inherited-"));
  try {
    const ownDir = path.join(root, "child-worktree");
    mkdirSync(ownDir, { recursive: true });
    const mine = path.join(ownDir, `${SELF}.jsonl`);

    // The parent's records come first, then far more of the session's own than
    // the scan will reach. Reading only the front is enough to answer.
    const lines = [
      JSON.stringify({ type: "assistant", sessionId: PARENT }),
      ...Array.from({ length: 5000 }, () =>
        JSON.stringify({ type: "assistant", sessionId: SELF, filler: "x".repeat(400) }),
      ),
    ];
    writeFileSync(mine, lines.join("\n") + "\n", "utf8");

    const parentDir = path.join(root, "parent-worktree");
    mkdirSync(parentDir, { recursive: true });
    writeFileSync(path.join(parentDir, `${PARENT}.jsonl`), "{}\n", "utf8");

    const result = inspectTranscript(mine, SELF, { scanLimitBytes: 8 * 1024 });
    assert.equal(result?.records, 1);
    assert.equal(result?.parentLive, true);
    assert.ok(result!.own < 5000, "the scan stopped before the end of the file");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unreadable transcript is silence, not a crash", () => {
  assert.equal(inspectTranscript(path.join(tmpdir(), "no-such-transcript.jsonl"), SELF), null);
});

test("a malformed line does not stop the scan", () => {
  const root = mkdtempSync(path.join(tmpdir(), "inherited-"));
  try {
    const mine = path.join(root, `${SELF}.jsonl`);
    writeFileSync(
      mine,
      ["not json at all", JSON.stringify({ type: "assistant", sessionId: PARENT })].join("\n"),
      "utf8",
    );
    writeFileSync(path.join(root, `${PARENT}.jsonl`), "{}\n", "utf8");
    assert.equal(inspectTranscript(mine, SELF)?.records, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
