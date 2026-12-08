/**
 * Idempotency under a real race (FR-009). Several copies of one POST, same
 * token, same Idempotency-Key and same body, arrive at once. Exactly one runs:
 * one external link is written, one 201 carries it, and every other copy is
 * either the replay of that 201 or 409 idempotency_in_progress. Nothing 500s.
 *
 * This needs a real multi-connection Postgres. pglite is a single session, so
 * the copies would queue one behind another and the race would never happen;
 * a pass there would prove nothing. So the suite asserts
 * TEST_CONCURRENCY_DATABASE_URL and fails loudly without it. It never skips.
 * It creates a throwaway database on that service, migrates it, and drops it.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { apiV1Env, seedWorkspace } from "./harness";

const COPIES = 8;

async function startRaceDatabase() {
  const adminUrl = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(
    adminUrl,
    "the /api/v1 idempotency race requires TEST_CONCURRENCY_DATABASE_URL, naming a local native PostgreSQL service; this gate does not skip",
  );
  const parsed = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "the race proof refuses a non-loopback service");
  const databaseName = `pe_api_v1_idem_${randomBytes(12).toString("hex")}`;
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
  url.searchParams.set("connection_limit", String(COPIES + 2));
  const drop = async () => {
    // Only the database this run generated and created is ever dropped.
    try {
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  };
  try {
    const migrator = new Client({ connectionString: url.toString() });
    await migrator.connect();
    try {
      const root = path.join(process.cwd(), "prisma/migrations");
      const dirs = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
      for (const dir of dirs) await migrator.query(readFileSync(path.join(root, dir, "migration.sql"), "utf8"));
    } finally {
      await migrator.end();
    }
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), kind: "native-postgres", stop: drop };
}

test("concurrent copies of one keyed POST write exactly one link", async () => {
  const db = await startRaceDatabase();
  const env = await apiV1Env(db);
  try {
    const { prisma, call, makeToken } = env;
    const a = await seedWorkspace(prisma, `idem-race-${randomBytes(4).toString("hex")}`);
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Shade", ["projects:read", "links:write"]);
    const url = `/api/v1/projects/${a.project.id}/links`;
    const body = { provider: "shade", external_id: "race_drive", url: "https://app.shade.inc/d/race", label: "Race" };

    const results = await Promise.all(
      Array.from({ length: COPIES }, () => call("POST", url, { token, body, headers: { "Idempotency-Key": "race-key" } })),
    );

    const statuses = results.map((res) => res.status);
    assert.ok(statuses.every((status) => status === 201 || status === 409), `unexpected statuses ${statuses.join(",")}`);
    const created = results.filter((res) => res.status === 201);
    assert.ok(created.length >= 1, "one copy ran");
    const ran = created.filter((res) => res.headers.get("idempotent-replayed") !== "true");
    assert.equal(ran.length, 1, `exactly one copy ran the write, got ${ran.length}`);
    for (const replay of created) assert.deepEqual(replay.body, ran[0]!.body, "every 201 is the same link");
    for (const res of results.filter((r) => r.status === 409)) {
      assert.equal(res.body.error.code, "idempotency_in_progress", JSON.stringify(res.body));
    }
    assert.equal(await prisma.externalLink.count({ where: { projectId: a.project.id, externalId: "race_drive" } }), 1, "exactly one row");
    const keys = await prisma.apiIdempotencyKey.findMany({ where: { key: "race-key" } });
    assert.equal(keys.length, 1);
    assert.equal(keys[0]!.state, "completed");

    // Once settled, a late copy replays.
    const late = await call("POST", url, { token, body, headers: { "Idempotency-Key": "race-key" } });
    assert.equal(late.status, 201);
    assert.deepEqual(late.body, ran[0]!.body);
  } finally {
    await env.prisma.$disconnect();
    await db.stop();
  }
});
