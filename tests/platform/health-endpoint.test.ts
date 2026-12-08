/**
 * The health endpoint's contract with the outside world.
 *
 * It is unauthenticated by necessity: an uptime monitor cannot sign in. That
 * makes its response a public API surface, and the risk is the usual one for
 * health checks, which is that they get chatty. A caller must be able to learn
 * "is it up" and nothing that helps them attack it: no hostname, no connection
 * string, no driver error text, no table or column names, no version numbers.
 *
 * The migration-count guard is here rather than in the route because it needs
 * the filesystem, which the deployed serverless bundle does not have.
 */
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { expectedMigrationCount } from "../../lib/observability/migration-manifest";
import {
  buildHealthReport,
  classifyMigrations,
} from "../../lib/observability/health";

const ROUTE_PATH = join(process.cwd(), "app", "api", "health", "route.ts");

test("the expected migration count comes from the build, not from a constant", () => {
  // A hand-maintained constant was tried first and drifted within the hour:
  // main landed two migrations while the branch was open and CI failed on a
  // stale number rather than on a defect. next.config.ts counts the directory
  // at build time instead, so the value is correct by construction. This test
  // is what stops it regressing to a literal.
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  assert.match(
    config,
    /PE_EXPECTED_MIGRATIONS: expectedMigrationCount\(\)/,
    "next.config.ts must supply the migration count for /api/health",
  );
  assert.match(
    config,
    /readdirSync\(join\(__dirname, "prisma", "migrations"\)/,
    "the count must be read from prisma/migrations, not written by hand",
  );

  // And the count it would produce is the real one.
  const onDisk = readdirSync(join(process.cwd(), "prisma", "migrations"), {
    withFileTypes: true,
  }).filter((entry) => entry.isDirectory()).length;
  assert.ok(onDisk > 0, "prisma/migrations should hold migrations");

  const saved = process.env.PE_EXPECTED_MIGRATIONS;
  try {
    process.env.PE_EXPECTED_MIGRATIONS = String(onDisk);
    assert.equal(expectedMigrationCount(), onDisk);
  } finally {
    if (saved === undefined) delete process.env.PE_EXPECTED_MIGRATIONS;
    else process.env.PE_EXPECTED_MIGRATIONS = saved;
  }
});

test("an unavailable migration count never invents an outage", () => {
  const saved = process.env.PE_EXPECTED_MIGRATIONS;
  try {
    delete process.env.PE_EXPECTED_MIGRATIONS;
    assert.equal(expectedMigrationCount(), null);
    process.env.PE_EXPECTED_MIGRATIONS = "";
    assert.equal(expectedMigrationCount(), null);
    process.env.PE_EXPECTED_MIGRATIONS = "not-a-number";
    assert.equal(expectedMigrationCount(), null);
  } finally {
    if (saved === undefined) delete process.env.PE_EXPECTED_MIGRATIONS;
    else process.env.PE_EXPECTED_MIGRATIONS = saved;
  }

  // Unknown count still reports a half-applied schema, which is the state
  // worth waking someone for, and still refuses to guess about "pending".
  assert.equal(classifyMigrations(40, 1, null), "failed");
  assert.equal(classifyMigrations(40, 0, null), "ok");
});

test("an unauthenticated caller learns four things and no more", () => {
  const { report } = buildHealthReport("ok", "ok", new Date("2026-07-31T12:00:00Z"));

  assert.deepEqual(Object.keys(report).sort(), [
    "checkedAt",
    "database",
    "migrations",
    "status",
  ]);
  assert.deepEqual(report, {
    status: "ok",
    database: "ok",
    migrations: "ok",
    checkedAt: "2026-07-31T12:00:00.000Z",
  });

  // Every value is drawn from a closed set. Nothing is free text.
  const closed = {
    status: ["ok", "degraded"],
    database: ["ok", "unreachable"],
    migrations: ["ok", "pending", "failed", "unknown"],
  };
  for (const [field, allowed] of Object.entries(closed)) {
    assert.ok(allowed.includes(report[field as keyof typeof report] as string));
  }
});

test("the healthy and unhealthy states map to 200 and 503", () => {
  // A monitor that only reads the status line has to get the same answer as
  // one that parses the body.
  assert.equal(buildHealthReport("ok", "ok").httpStatus, 200);
  assert.equal(buildHealthReport("ok", "unknown").httpStatus, 200);
  assert.equal(buildHealthReport("unreachable", "unknown").httpStatus, 503);
  assert.equal(buildHealthReport("ok", "failed").httpStatus, 503);
  assert.equal(buildHealthReport("ok", "pending").httpStatus, 503);

  assert.equal(buildHealthReport("ok", "failed").report.status, "degraded");
  assert.equal(buildHealthReport("unreachable", "unknown").report.status, "degraded");
});

test("unknown migration state is not an outage", () => {
  // A fresh database, or a role that cannot see _prisma_migrations. Paging on
  // either would train the owner to ignore the endpoint.
  const { report, httpStatus } = buildHealthReport("ok", "unknown");
  assert.equal(report.status, "ok");
  assert.equal(httpStatus, 200);
});

test("migration classification", () => {
  const expected = 51;
  assert.equal(classifyMigrations(51, 0, expected), "ok");
  // A half-applied schema outranks everything: the deploy said it succeeded.
  assert.equal(classifyMigrations(51, 1, expected), "failed");
  assert.equal(classifyMigrations(40, 2, expected), "failed");
  // Code ahead of schema: migrate deploy did not run, or ran elsewhere.
  assert.equal(classifyMigrations(50, 0, expected), "pending");
  // Database ahead of code is normal mid-rollout and is not an alert.
  assert.equal(classifyMigrations(52, 0, expected), "ok");
  assert.equal(classifyMigrations(Number.NaN, 0, expected), "unknown");
});

test("the caught error is logged server-side and never serialized to the caller", () => {
  const source = readFileSync(ROUTE_PATH, "utf8");

  assert.ok(
    source.includes("logError({ route: ROUTE, phase: \"database\" }, error)"),
    "the underlying error must reach the server log, where the owner can read it",
  );

  // The response is built from buildHealthReport's return value alone.
  const responseCall = source.slice(source.indexOf("return Response.json("));
  for (const leak of ["error", "message", "stack", "POSTGRES", "process.env"]) {
    assert.ok(
      !responseCall.includes(leak),
      `the response body must not include "${leak}": an unauthenticated caller gets a status, not a diagnosis`,
    );
  }
});

test("the health check is never cached", () => {
  const source = readFileSync(ROUTE_PATH, "utf8");
  assert.match(source, /export const dynamic = "force-dynamic"/);
  assert.match(source, /cache-control": "no-store/);
});

test("the route reads migrations without reaching around the tenant guard", () => {
  const source = readFileSync(ROUTE_PATH, "utf8");
  // scripts/check-tenancy.mjs bans the unscoped client outside its allowlist,
  // and app/api is not on it. $queryRaw is not a model operation, so the
  // scoped client serves this with no tenant scope and no exemption.
  assert.ok(
    !/\bprismaUnsafe\b/.test(source.replace(/\/\*[\s\S]*?\*\//g, "")),
    "the health route must not use the unscoped client",
  );
  assert.ok(source.includes("prisma.$queryRaw"), "raw SQL is how it stays inside the guard");
});
