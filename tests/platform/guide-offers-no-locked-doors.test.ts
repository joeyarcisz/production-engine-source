/**
 * THE GUIDE MAY ONLY LIST DOORS THE READER CAN OPEN.
 *
 * /app/help is the one screen that lists a guidance topic to somebody who is
 * not already standing on its page, so it is the one screen where an entry for
 * a surface the reader cannot reach becomes a dead link. Two surfaces qualify:
 * /app/observability and /app/timeline call `requirePlatformOwner()`, which
 * answers 404, not 403, for every workspace member.
 *
 * The flag that marks them is hand-written, and a hand-written flag drifts. So
 * this reads the route files instead of trusting the flag: a page that guards
 * itself must be marked, and a page that does not must not be. Adding the next
 * platform-owner surface with a guidance entry and forgetting the flag fails
 * here rather than in front of a customer.
 *
 * `decidePathAccess()` is not the check. It answers "allow" for both routes on
 * purpose, because it models workspace sections and platform ownership is
 * enforced a layer below it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GUIDANCE_TOPICS,
  guidanceTopicsFor,
  type GuidanceTopic,
} from "../../lib/product-guidance";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/**
 * Source with comments removed.
 *
 * The first version of the check below grepped the raw file and flagged
 * /app/help, whose only mention of the guard is the sentence explaining why
 * the guard matters. A prose mention is not a call.
 */
function code(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

/** The page file a topic describes, when the route is a real page. */
function pageFileFor(topic: GuidanceTopic): string | null {
  for (const prefix of topic.match) {
    const file = `app${prefix}/page.tsx`;
    if (existsSync(path.join(ROOT, file))) return file;
  }
  return null;
}

test("platformOwnerOnly matches the guard the page actually runs", () => {
  const wrong: string[] = [];
  for (const topic of GUIDANCE_TOPICS) {
    const file = pageFileFor(topic);
    if (!file) continue;
    const guarded = code(file).includes("requirePlatformOwner(");
    const flagged = topic.platformOwnerOnly === true;
    if (guarded !== flagged) {
      wrong.push(
        guarded
          ? `${topic.id} (${file}) calls requirePlatformOwner() and is not marked platformOwnerOnly`
          : `${topic.id} (${file}) is marked platformOwnerOnly and does not call requirePlatformOwner()`,
      );
    }
  }
  assert.deepEqual(
    wrong,
    [],
    `Guidance entries whose flag disagrees with their page:\n  ${wrong.join("\n  ")}`,
  );
});

test("a workspace member is offered no platform-owner topic", () => {
  const listed = guidanceTopicsFor(false);
  assert.deepEqual(
    listed.filter((topic) => topic.platformOwnerOnly).map((topic) => topic.id),
    [],
  );
  assert.ok(listed.length > 0, "the member guide must not be empty");
});

test("the platform owner still gets every topic", () => {
  assert.deepEqual(
    guidanceTopicsFor(true).map((topic) => topic.id),
    GUIDANCE_TOPICS.map((topic) => topic.id),
  );
  assert.ok(
    guidanceTopicsFor(true).length > guidanceTopicsFor(false).length,
    "the two lists must differ, or the flag has stopped being applied",
  );
});
