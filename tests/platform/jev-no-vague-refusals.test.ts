/**
 * A vague request always gets a best-effort result, never a refusal. Only an
 * off-topic request may be turned away, so no product surface may ask the
 * JEV gate for "too_vague". The check stays in lib/jev-core.ts for tooling.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("no product surface refuses a request for being too vague", () => {
  const hits = execFileSync("git", ["grep", "-l", "too_vague", "--", "lib", "app", "components"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .filter((file) => file !== "lib/jev-core.ts");
  assert.deepEqual(hits, []);
});
