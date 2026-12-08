import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Every process.env.X the live product reads must be documented in
 * .env.example, so a fresh deploy has a chance to notice it's missing
 * before something fails silently. RESEND_API_KEY was the case that
 * prompted this test: unset, it makes "Forgot password" always return
 * success (correct, to avoid leaking which emails have accounts) while
 * silently never sending the reset email, and nothing in .env.example said
 * the var existed.
 *
 * A var can be exempt from this rule, but only by being named in
 * EXCLUDED_VARS below with a reason. That keeps the exclusion list itself
 * reviewable instead of a one-off decision made only in a PR description.
 */

// "prisma" holds the seed script referenced in EXCLUDED_VARS below; it has
// to be in scope or that exclusion would be unreachable (nothing would ever
// find the var to exclude) and the "no stale exclusion" test below would
// wrongly flag it for removal. "specs" is agent working notes, gitignored
// and absent from a clean checkout, so it is deliberately not scanned.
const SCAN_DIRS = ["app", "lib", "components", "scripts", "prisma"];
const SCAN_ROOT_FILES = ["proxy.ts", "playwright.config.mjs"];
const SCAN_EXT = /\.(ts|tsx|js|jsx|mjs|mts)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "generated"]);

/**
 * Read but deliberately NOT in .env.example, with the reason each one is
 * excluded rather than documented for a fresh deploy:
 */
const EXCLUDED_VARS: Record<string, string> = {
  // TYPESAFE_API_KEY is documented in .env.example since #601, so it is no
  // longer excluded. The activation flag stays README-only; the contract
  // check below still covers both.
  PE_JEV_SEARCH_ENABLED: "JEV activation and rollback, documented in README Meaning-aware search",
  // Clerk was replaced by native scrypt + signed-cookie auth (owner decision
  // 2026-07-09) and the Clerk webhook, sync, and config modules were deleted.
  // What remains is the seed's founder-membership id, which fills the
  // Clerk-era Membership.clerkUserId column for a locally seeded owner.
  // Documenting it in .env.example would imply a deploy-time setting.
  FOUNDER_CLERK_USER_ID: "dev seed script (prisma/seed.ts), not a deploy concern",
  PRODUCTION_ENGINE_DONOR_REPO: "build-time parity-manifest script, not a deploy concern",
  TEST_TIMINGS_OUT: "CI unit-shard timing output (scripts/test-shard.mjs), set only in ci.yml, not a deploy concern",

  // KB ingestion / benchmarking scripts: dev-time only, already have
  // working defaults, never read by the running application.
  CHUNK_SIZE: "KB ingestion script default, not read by the running app",
  KB_PATH: "KB ingestion script default, not read by the running app",
  DATABASE_URL: "KB ingestion/seed script fallback name; the running app reads POSTGRES_PRISMA_URL/POSTGRES_URL_NON_POOLING (see .env.example)",
  OPENAI_API_KEY: "KB ingestion script fallback alongside AI_GATEWAY_API_KEY, which covers the live app",
  RAG_SMOKE_URL: "smoke-test script, not a deploy concern",
  ESTIMATES_AI_RAG_SMOKE_QUERY: "smoke-test script, not a deploy concern",
  ESTIMATES_AI_RAG_SMOKE_SECRET: "smoke-test script, not a deploy concern",
  ESTIMATES_AI_RAG_SMOKE_URL: "smoke-test script, not a deploy concern",
  LOW_RATE_GENERATED_CASES: "offline review script, not a deploy concern",
  LOW_RATE_GENERATED_CONCURRENCY: "offline review script, not a deploy concern",
  LOW_RATE_GENERATED_MODEL: "offline review script, not a deploy concern",
  LOW_RATE_GENERATED_RETRIES: "offline review script, not a deploy concern",
  LOW_RATE_REVIEW_GOLDEN_CASES: "offline review script, not a deploy concern",
  EXAMPLE_PROJECT_TENANT_SLUG: "dev seeding script (scripts/seed-example-project.ts), not a deploy concern",
  WALK_BASE_URL: "walkthrough video recorder (scripts/walkthroughs/capture.mjs), local only, not a deploy concern",
  WALK_OUT_DIR: "walkthrough video recorder (scripts/walkthroughs), local only, not a deploy concern",
  WALK_SESSION: "walkthrough video recorder (scripts/walkthroughs/capture.mjs), local only, not a deploy concern",
  WALK_DRY: "walkthrough video recorder (scripts/walkthroughs/capture.mjs), local only, not a deploy concern",

  // Internal test-only flag. Its own docstring says it must 404 on every
  // real deployment; documenting it in .env.example as something to set
  // would contradict that.
  PE_STATUS_PROBE: "test-only flag; must stay unset on every real deployment",
  PE_MONITORING_FORCE:
    "test-only flag; it exists so the monitoring transport can be proven " +
    "outside a production build, and setting it on a deployment would only " +
    "turn emission on in an environment that already has NODE_ENV=production",

  // Derived at build time in next.config.ts, not set by an operator.
  NEXT_PUBLIC_SENTRY_CLIENT:
    "computed in next.config.ts from NEXT_PUBLIC_SENTRY_DSN so it inlines to " +
    "a literal and the browser SDK can be dead-code-eliminated; setting it by " +
    "hand would ship or withhold the SDK independently of the DSN",
  PE_EXPECTED_MIGRATIONS:
    "computed in next.config.ts by counting prisma/migrations, because that " +
    "directory is not traced into the serverless bundle; a hand-set value " +
    "would make /api/health report a migration gap that does not exist",

  // Standard test-runner / CI / platform variables, not application config.
  CI: "standard CI environment variable",
  MIGRATION_DROP_BASE:
    "CI-only input to scripts/check-migration-drops.mjs (the base commit to compare against); never app config",
  NODE_ENV: "standard Node environment variable",
  NODE_TEST_CONTEXT: "Node's built-in test runner sets this itself",
  VITEST: "test-runner detection, not application config",
  PLAYWRIGHT_BASE_URL: "Playwright's own runner config, documented in its own setup, not .env.local",
  PLAYWRIGHT_PORT: "Playwright's own runner config, documented in its own setup, not .env.local",
  PLAYWRIGHT_PREBUILT: "Playwright's own runner config, documented in its own setup, not .env.local",
  VERCEL_ENV: "injected automatically by Vercel; never set by hand",
  TREATMENT_BLOB_STORE_ID:
    "injected by connecting the dedicated private Blob store with the TREATMENT_BLOB " +
    "prefix in Vercel Production; required for production treatment images, while development uses memory",
  TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY:
    "injected with TREATMENT_BLOB_STORE_ID by the same store connection; verifies private-store " +
    "upload-completed callbacks (lib/private-blob.ts), so production uploads need it",
  VERCEL_PROJECT_PRODUCTION_URL: "injected automatically by Vercel; never set by hand",
  VERCEL_URL: "injected automatically by Vercel; never set by hand",
  VERCEL_GIT_COMMIT_SHA: "injected automatically by Vercel; never set by hand",
  NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "injected automatically by Vercel; never set by hand",
  NEXT_PUBLIC_VERCEL_ENV:
    "injected automatically by Vercel, and only when the project has " +
    '"Automatically expose System Environment Variables" enabled; never set ' +
    "by hand. The analytics gate treats it as a veto rather than a " +
    "requirement for exactly that reason, so an absent value is correct and " +
    "documenting it as configurable would invite someone to set it locally " +
    "and defeat the gate.",
};

function* walk(entry: string): Generator<string> {
  const stat = statSync(entry);
  if (stat.isFile()) {
    if (SCAN_EXT.test(entry)) yield entry;
    return;
  }
  for (const child of readdirSync(entry, { withFileTypes: true })) {
    if (SKIP_DIRS.has(child.name)) continue;
    const childPath = path.join(entry, child.name);
    if (child.isDirectory()) yield* walk(childPath);
    else if (SCAN_EXT.test(child.name)) yield childPath;
  }
}

function readEnvVarsFromCode(): Set<string> {
  const found = new Set<string>();
  const targets = [...SCAN_DIRS, ...SCAN_ROOT_FILES];
  for (const target of targets) {
    try {
      statSync(target);
    } catch {
      continue;
    }
    for (const file of walk(target)) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) {
        found.add(match[1]);
      }
    }
  }
  return found;
}

function readEnvVarsFromExample(): Set<string> {
  const source = readFileSync(".env.example", "utf8");
  const found = new Set<string>();
  for (const match of source.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)) {
    found.add(match[1]);
  }
  return found;
}

test(".env.example documents every process.env var the app reads, or excludes it with a reason", () => {
  const readByCode = readEnvVarsFromCode();
  const documented = readEnvVarsFromExample();

  const undocumented = [...readByCode].filter(
    (name) => !documented.has(name) && !(name in EXCLUDED_VARS),
  );

  assert.deepEqual(
    undocumented.sort(),
    [],
    `The following env vars are read by the app but missing from both ` +
      `.env.example and EXCLUDED_VARS in this test: ${undocumented.join(", ")}. ` +
      `Add each one to .env.example with a comment explaining whether it's ` +
      `required or optional, or add it to EXCLUDED_VARS here with a reason.`,
  );
});

test("EXCLUDED_VARS does not carry a stale entry for a var .env.example already documents", () => {
  const documented = readEnvVarsFromExample();
  const stale = Object.keys(EXCLUDED_VARS).filter((name) => documented.has(name));
  assert.deepEqual(
    stale,
    [],
    `These EXCLUDED_VARS entries are now documented in .env.example and should be removed from the exclusion list: ${stale.join(", ")}`,
  );
});

test("EXCLUDED_VARS does not carry a stale entry for a var the app no longer reads", () => {
  const readByCode = readEnvVarsFromCode();
  const stale = Object.keys(EXCLUDED_VARS).filter((name) => !readByCode.has(name));
  assert.deepEqual(
    stale,
    [],
    `These EXCLUDED_VARS entries are no longer read anywhere in the app and should be removed: ${stale.join(", ")}`,
  );
});


test("README documents the server-managed JEV settings and rollback", () => {
  const readme = readFileSync("README.md", "utf8");
  assert.match(readme, /`TYPESAFE_API_KEY` through the approved secret store/);
  assert.match(readme, /`PE_JEV_SEARCH_ENABLED=true` on the server/);
  assert.match(readme, /flag off, or set it to `false`, to restore ordinary search/);
});
