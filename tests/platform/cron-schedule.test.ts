/**
 * Cron routes only fire on Vercel when registered in vercel.json.
 * An unregistered route is dead code: it exists, passes review, and never
 * runs. Found during the 2026-08-13 readiness audit when the QuickBooks
 * cron routes shipped without a crons block entry.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const CRON_DIR = join(process.cwd(), "app", "api", "cron");
const VERCEL_JSON = join(process.cwd(), "vercel.json");

function listCronRouteDirs(): string[] {
  return readdirSync(CRON_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => existsSync(join(CRON_DIR, entry.name, "route.ts")))
    .map((entry) => entry.name)
    .sort();
}

function readCrons(): { path: string; schedule: string }[] {
  const config = JSON.parse(readFileSync(VERCEL_JSON, "utf8")) as {
    crons?: { path: string; schedule: string }[];
  };
  return config.crons ?? [];
}

test("every cron route is scheduled exactly once in vercel.json", () => {
  const routeDirs = listCronRouteDirs();
  const crons = readCrons();

  for (const dir of routeDirs) {
    const expectedPath = `/api/cron/${dir}`;
    const matches = crons.filter((entry) => entry.path === expectedPath);
    assert.equal(
      matches.length,
      1,
      `cron route "${dir}" must have exactly one vercel.json crons entry at ${expectedPath}; ` +
        `zero entries means the route never fires, and duplicates mean it fires twice`,
    );
  }
});

test("every vercel.json crons entry points at an existing cron route", () => {
  const routeDirs = new Set(listCronRouteDirs());
  const crons = readCrons();

  for (const entry of crons) {
    const prefix = "/api/cron/";
    assert.ok(
      entry.path.startsWith(prefix),
      `crons entry path "${entry.path}" must start with ${prefix}`,
    );
    const dir = entry.path.slice(prefix.length);
    assert.ok(
      routeDirs.has(dir),
      `vercel.json crons entry "${entry.path}" has no matching app/api/cron/${dir}/route.ts; ` +
        `a stale crons entry with no matching route is dead configuration`,
    );
  }
});

test("every cron route guards with verifyCronSecret", () => {
  const routeDirs = listCronRouteDirs();

  for (const dir of routeDirs) {
    const source = readFileSync(join(CRON_DIR, dir, "route.ts"), "utf8");
    assert.ok(
      source.includes("verifyCronSecret"),
      `app/api/cron/${dir}/route.ts must call verifyCronSecret; ` +
        `a scheduled route that skips this guard is a public, unauthenticated trigger`,
    );
  }
});
