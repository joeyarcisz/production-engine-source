/**
 * Turbopack's on-disk cache stays off for build and dev.
 *
 * With it on, a Vercel production build restored .next/cache from an earlier
 * deployment and shipped a stylesheet compiled from an older app/globals.css
 * (e360ba6a, #537): READY on the right commit, missing the new rules, with no
 * error anywhere. next.config.ts carries the full account. The failure is
 * intermittent and silent, so a deploy check cannot be trusted to catch it;
 * this test is what stops the setting drifting back to Next's default.
 */
import { strict as assert } from "node:assert";
import test from "node:test";

import { defaultConfig } from "next/dist/server/config-shared";

import nextConfig from "../../next.config";

const FLAGS = [
  "turbopackFileSystemCacheForBuild",
  "turbopackFileSystemCacheForDev",
] as const;

test("next.config.ts turns Turbopack's file system cache off for build and dev", () => {
  for (const flag of FLAGS) {
    assert.equal(
      nextConfig.experimental?.[flag],
      false,
      `experimental.${flag} must be false; Next defaults it to true`,
    );
  }
});

test("Next still reads both flags under these names", () => {
  // Next renamed these once already (turbopackPersistentCaching*). If an
  // upgrade renames them again, the keys above become dead config and the
  // cache comes back on without a word, so fail here instead.
  for (const flag of FLAGS) {
    assert.ok(
      flag in (defaultConfig.experimental ?? {}),
      `Next no longer has experimental.${flag}; find its new name and set that to false`,
    );
  }
});
