/**
 * The plan check (lib/billing/plan-features.ts) sits where each feature's
 * credentials are used, so it holds for every route, cron and webhook that
 * reaches them. This reads the source to keep it that way: a new file that
 * decrypts QuickBooks or bank credentials, or calls either API, fails here
 * until it goes through the gated functions or is listed below with a reason.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /\bdecryptQuickBooksSecret\(/,
  /\bdecryptAccessToken\(/,
  /\bplaidPost\b/,
  /\bQB_API_BASE\b/,
];

/** Files that touch the credentials directly, each for a reason that needs no plan. */
const ALLOWED: Readonly<Record<string, string>> = {
  "lib/quickbooks.ts": "the QuickBooks client; getQuickBooksClient holds the plan check",
  "lib/plaid.ts": "the Plaid client; Link, connect and sync hold the plan check",
  "app/api/admin/quickbooks/callback/route.ts": "finishes a connection the plan-checked connect route started",
  "app/api/admin/quickbooks/disconnect/route.ts": "revokes the tokens; disconnecting is always allowed",
  "app/api/admin/integrations/plaid/link-token/route.ts": "checks the plan before it opens Link",
  "app/api/webhooks/plaid/route.ts": "fetches Plaid's webhook signing key; syncs go through syncPlaidItem",
};

const tracked = execFileSync("git", ["ls-files", "app", "lib"], { encoding: "utf8" })
  .split("\n")
  .filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path));

function functionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  const next = source.indexOf("\nexport ", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

test("only listed files touch QuickBooks or bank credentials", () => {
  const touching = tracked.filter((path) => {
    const source = readFileSync(path, "utf8");
    return CREDENTIAL_PATTERNS.some((pattern) => pattern.test(source));
  });
  for (const path of touching) {
    assert.ok(path in ALLOWED, `${path} reads QuickBooks or bank credentials outside the plan check`);
  }
  for (const path of Object.keys(ALLOWED)) {
    assert.ok(touching.includes(path), `${path} no longer touches credentials; drop it from ALLOWED`);
  }
});

test("the QuickBooks client and the Plaid entry points check the plan", () => {
  const quickbooks = readFileSync("lib/quickbooks.ts", "utf8");
  assert.match(functionBody(quickbooks, "getQuickBooksClient"), /tenantPlanAllows\("quickbooks"/);
  const plaid = readFileSync("lib/plaid.ts", "utf8");
  for (const name of ["connectPlaidItem", "syncPlaidItem"]) {
    assert.match(functionBody(plaid, name), /PlanAllows\("bankFeed"/, name);
  }
  const linkToken = readFileSync("app/api/admin/integrations/plaid/link-token/route.ts", "utf8");
  assert.match(linkToken, /PlanAllows\("bankFeed"/, "the link-token route");
});

test("every lapsed-plan refusal on a key or connection has a plan refusal beside it", () => {
  for (const path of ["lib/api-tokens.ts", "lib/oauth/server.ts", "lib/api-v1/route.ts"]) {
    const source = readFileSync(path, "utf8");
    const lapsed = source.match(/\bisWritable\(/g)?.length ?? 0;
    const plan = source.match(/\bplanAllows\("connector"/g)?.length ?? 0;
    assert.ok(lapsed > 0, `${path} has no plan checks at all`);
    assert.equal(plan, lapsed, `${path}: ${lapsed} lapsed-plan checks, ${plan} connector checks`);
  }
});
