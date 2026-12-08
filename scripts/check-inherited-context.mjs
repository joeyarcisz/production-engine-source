/**
 * A forked session inherits its parent's unfinished findings and acts on them
 * again.
 *
 * On 2026-09-04 one long-running session walked the app as a new beta producer,
 * filing a PR per defect it hit. It was forked. The fork's transcript is the
 * parent's transcript for its first 4,768 records, verbatim, under the PARENT's
 * sessionId. Everything the parent had noticed but not yet fixed was sitting in
 * the fork's context too, indistinguishable from its own work, and the fork had
 * no way to know it was a copy. One em-dash defect became six pull requests
 * (#401, #402, #403, #405, #406, #407) across the parent, the fork, and a
 * background task the parent had spawned for the same thing.
 *
 * Checking `gh pr list` does not catch this, which is what #408 assumed. Both
 * copies check, both see nothing, because neither has pushed yet. The window is
 * however long the work takes.
 *
 * So this runs at SessionStart and says the one thing the fork cannot work out
 * for itself: your context is not yours, and the session it came from is still
 * running.
 *
 * WIRED AT USER LEVEL, not from this repo. `~/.claude/settings.json` runs a
 * copy at `~/.claude/scripts/`. A repo hook was tried first and reached too
 * little: a `.claude/settings.json` only exists in worktrees whose base
 * contains it, and 10 of this repo's 14 worktrees were older than that commit
 * within the hour, including the one the fork that motivated this had run in.
 * This file stays here because it is where the tests are; edit and test here,
 * then copy it out. Nothing below is repo-specific.
 *
 * HOW A FORK IS RECOGNISED, and why the obvious test is wrong:
 *
 *   A forked transcript carries conversation records stamped with a sessionId
 *   that is not the transcript's own. That sounds like it should be readable
 *   off record 0, but record 0 is bookkeeping (`bridge-session`,
 *   `queue-operation`, `ai-title`) and is routinely written by whichever
 *   session enqueued the work. Keying on it called 8 ordinary sessions forks
 *   for every 1 real one. Only `user` and `assistant` records are conversation,
 *   so only those are counted.
 *
 *   A resumed or compacted session inherits records the same way, and that is
 *   fine: its parent has stopped. The parent's own transcript is therefore the
 *   tiebreak. If it is still being appended to, both are live and the findings
 *   are still owned. If it went quiet, this is a handoff and nothing is said.
 *
 * The limits, stated plainly: PARENT_LIVE_MS is a guess at "still running", and
 * a parent that is merely waiting on Joey looks idle after half an hour. That
 * direction is the safe one, since a wrong warning costs a session one command
 * and a wrong silence costs it a duplicate branch. The check never fails a
 * session: every path exits 0, and an unreadable or absent transcript is
 * silence, not an error.
 */
import { openSync, readSync, closeSync, existsSync, statSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** How recently the parent must have written to count as still running. */
const PARENT_LIVE_MS = 30 * 60 * 1000;

/** Records that carry conversation. Everything else is bookkeeping. */
const CONVERSATION = new Set(["user", "assistant"]);

/**
 * How much of a transcript to read.
 *
 * Transcripts on this machine reach 359 MB. Reading one whole cost 3.7s and
 * several hundred MB of memory, at every single session start, which is not a
 * price worth paying to answer a yes/no question. Inherited records are a
 * PREFIX: a fork's copy of its parent comes before anything the fork itself
 * says, so the answer is settled early and the tail is only its own work.
 * 16 MB is far past where the 2026-09-04 fork's 1,766 inherited records ended.
 */
const SCAN_LIMIT_BYTES = 16 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;

/**
 * Yield whole lines from the front of a file, up to `limit` bytes.
 *
 * Read synchronously in chunks rather than with a stream, so the caller stays
 * a plain function the tests can drive without async.
 */
function* headLines(filePath, limit) {
  let fd;
  try {
    fd = openSync(filePath, "r");
  } catch {
    return;
  }

  try {
    const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
    let carry = "";
    let read = 0;

    while (read < limit) {
      const n = readSync(fd, buffer, 0, Math.min(CHUNK_BYTES, limit - read), null);
      if (n <= 0) break;
      read += n;

      const text = carry + buffer.toString("utf8", 0, n);
      const lines = text.split("\n");
      carry = lines.pop() ?? "";
      for (const line of lines) if (line) yield line;
    }

    if (carry) yield carry;
  } finally {
    closeSync(fd);
  }
}

/**
 * Locate a session's transcript, given any transcript beside or near it.
 *
 * Not necessarily a sibling: forking a session also gives it a new git
 * worktree, and a transcript is filed under a directory named for the working
 * directory it ran in. The 2026-09-04 fork's parent was one project directory
 * over. So look in this transcript's own directory first, then in each sibling
 * directory under the projects root.
 */
function findTranscript(fromTranscript, sessionId) {
  const name = `${sessionId}.jsonl`;
  const ownDir = path.dirname(fromTranscript);

  const beside = path.join(ownDir, name);
  if (existsSync(beside)) return beside;

  const projectsRoot = path.dirname(ownDir);
  let entries;
  try {
    entries = readdirSync(projectsRoot, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(projectsRoot, entry.name, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Report whose conversation is sitting in this transcript.
 *
 * Returns null when the transcript holds only its own records, cannot be read,
 * or does not exist.
 */
export function inspectTranscript(transcriptPath, sessionId, options = {}) {
  const now = options.now ?? Date.now();
  const liveWithinMs = options.liveWithinMs ?? PARENT_LIVE_MS;

  if (!existsSync(transcriptPath)) return null;

  const inherited = new Map();
  let own = 0;

  for (const line of headLines(transcriptPath, options.scanLimitBytes ?? SCAN_LIMIT_BYTES)) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!CONVERSATION.has(record.type)) continue;
    const id = record.sessionId;
    if (!id) continue;
    if (id === sessionId) own += 1;
    else inherited.set(id, (inherited.get(id) ?? 0) + 1);
  }

  if (inherited.size === 0) return null;

  const [parentSessionId, records] = [...inherited].sort((a, b) => b[1] - a[1])[0];

  const parentTranscript = findTranscript(transcriptPath, parentSessionId);

  let idleMs = null;
  if (parentTranscript) {
    try {
      idleMs = now - statSync(parentTranscript).mtimeMs;
    } catch {
      idleMs = null;
    }
  }

  // `records` and `own` count what the bounded scan saw, not the whole file.
  // Both are floors. Only `records > 0` decides anything.
  return {
    parentSessionId,
    parentTranscript,
    records,
    own,
    idleMs,
    parentLive: idleMs !== null && idleMs < liveWithinMs,
  };
}

/** The notice a fork of a running session needs before it touches anything. */
export function warningFor(result) {
  const minutes = Math.max(1, Math.round(result.idleMs / 60000));
  const ago = `${minutes} minute${minutes === 1 ? "" : "s"} ago`;

  return [
    `This session did not start empty. ${result.records} conversation records in its ` +
      `transcript belong to session ${result.parentSessionId}, which wrote to its own ` +
      `transcript ${ago} and is most likely still running.`,
    `Everything that session had noticed but not yet fixed is in your context too, and ` +
      `it reads exactly like your own unfinished work. It is not. That session still ` +
      `owns it, and if you act on it you will duplicate work it is doing right now.`,
    `Before claiming any defect you did not find yourself in this session:`,
    `    git fetch origin --prune\n    git ls-remote --heads origin\n    gh pr list --state open`,
    `A remote branch is a claim even with no pull request behind it yet. If one covers ` +
      `the work, say so and stop. When the work is yours, push the branch before the ` +
      `first edit so your claim is visible to the others.`,
  ].join("\n\n");
}

async function main() {
  let payload = "";
  for await (const chunk of process.stdin) payload += chunk;

  let hook;
  try {
    hook = JSON.parse(payload);
  } catch {
    return;
  }

  const transcriptPath = hook.transcript_path;
  const sessionId = hook.session_id;
  if (!transcriptPath || !sessionId) return;

  const result = inspectTranscript(transcriptPath, sessionId);
  if (!result || !result.parentLive) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: warningFor(result),
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {});
}
