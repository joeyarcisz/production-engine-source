/**
 * The seven v1 webhook events are queued in the same transaction as the
 * write they report (T201, FR-013, spec "Partial completion"). If the
 * delivery row cannot be written, the change itself does not happen; there
 * is never a change without its event, or an event without its change.
 *
 * The proof makes every insert into WebhookDelivery fail with a trigger, then
 * runs each write path, app and API, and checks that nothing was saved. A
 * control run without the trigger then saves the change and its delivery.
 *
 * This needs a real Postgres: a Prisma connection to pglite does not survive
 * a database error, so the failing insert would kill the suite rather than
 * roll one write back. The suite asserts TEST_CONCURRENCY_DATABASE_URL and
 * fails loudly without it. It never skips. It creates a throwaway database on
 * that service, migrates it, and drops it.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, apiV1Env, seedWorkspace } from "./harness";
import { appRouteLoader, callRoute } from "./app-routes";

async function startRealDatabase() {
  const adminUrl = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(
    adminUrl,
    "the webhook event atomicity proof requires TEST_CONCURRENCY_DATABASE_URL, naming a local native PostgreSQL service; this gate does not skip",
  );
  const parsed = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "the atomicity proof refuses a non-loopback service");
  const databaseName = `pe_api_v1_whatom_${randomBytes(12).toString("hex")}`;
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  const url = new URL(adminUrl);
  url.pathname = `/${databaseName}`;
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

test("a write whose webhook delivery cannot be queued is rolled back", async () => {
  const db = await startRealDatabase();
  const env = await apiV1Env(db);
  const loader = await appRouteLoader();
  const { Client } = await import("pg");
  const sql = new Client({ connectionString: db.url });
  sql.on("error", () => {});
  let sqlOpen = false;
  try {
    const { prisma, withTenant, call, makeToken } = env;
    const a = await seedWorkspace(prisma, `whatom-${randomBytes(4).toString("hex")}`);
    (globalThis as Record<string, unknown>).__parityUser = {
      id: a.adminUserId,
      email: "admin@whatom.test",
      name: "Atomicity Admin",
      role: "admin",
      permissions: [],
      dashboardVariant: null,
      producerOsEnabled: false,
      tenantId: a.tenant.id,
      accessibleProjectIds: null,
    };
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Shade", [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES]);
    await prisma.webhookEndpoint.create({
      data: {
        tenantId: a.tenant.id,
        name: "Everything new",
        kind: "webhook",
        urlEncrypted: Buffer.from("x"),
        urlHost: "hooks.example.com",
        events: [
          "project_updated",
          "deliverable_created",
          "deliverable_status_changed",
          "deliverable_version_created",
          "review_note_created",
          "schedule_day_created",
          "schedule_day_updated",
        ],
      },
    });
    const projectOne = await loader.load("app/api/production/projects/[id]/route.ts");
    const deliverableList = await loader.load("app/api/production/projects/[id]/deliverables/route.ts");
    const scheduleList = await loader.load("app/api/production/schedule/route.ts");
    const scheduleOne = await loader.load("app/api/production/schedule/[id]/route.ts");
    const closeProject = await loader.load("app/api/wrap/projects/[id]/close/route.ts");
    const duplicateProject = await loader.load("app/api/production/projects/[id]/duplicate/route.ts");
    const { buildAssistantApprovalExecutors } = await import("../../../lib/assistant-approval-executors");
    const { buildProjectAssistantTools } = await import("../../../lib/project-assistant-tools");
    const review = await import("../../../lib/review-space-server");
    const { parseReviewNoteInput } = await import("../../../lib/review-space");

    await sql.connect();
    sqlOpen = true;
    await sql.query(`CREATE FUNCTION refuse_webhook_delivery() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'webhook delivery refused for the atomicity proof'; END $$ LANGUAGE plpgsql`);
    await sql.query(`CREATE TRIGGER refuse_webhook_delivery BEFORE INSERT ON "WebhookDelivery" FOR EACH ROW EXECUTE FUNCTION refuse_webhook_delivery()`);

    const inScope = <T>(fn: () => Promise<T>) => withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, fn);
    const state = async () => ({
      project: await prisma.project.findUniqueOrThrow({ where: { id: a.project.id }, select: { name: true, agency: true, phase: true, deletedAt: true } }),
      projects: await prisma.project.count({ where: { tenantId: a.tenant.id } }),
      deliverables: await prisma.deliverable.count({ where: { projectId: a.project.id } }),
      status: (await prisma.deliverable.findUniqueOrThrow({ where: { id: a.deliverable.id }, select: { status: true } })).status,
      versions: await prisma.deliverableVersion.count({ where: { deliverableId: a.deliverable.id } }),
      notes: await prisma.reviewNote.count({ where: { deliverableVersionId: a.version.id } }),
      days: await prisma.scheduleDay.count({ where: { projectId: a.project.id } }),
      holdStatus: (await prisma.scheduleDay.findUniqueOrThrow({ where: { id: a.shootDay.id }, select: { holdStatus: true } })).holdStatus,
      deliveries: await prisma.webhookDelivery.count(),
    });
    const before = await state();

    // App writes: each route answers 500 and saves nothing.
    await inScope(async () => {
      const edits = [
        await callRoute(projectOne, "PATCH", { id: a.project.id }, { title: "Should not stick" }),
        await callRoute(deliverableList, "POST", { id: a.project.id }, { title: "Should not exist" }),
        await callRoute(scheduleList, "POST", {}, { projectId: a.project.id, date: "2026-10-30", startTime: "08:00" }),
        await callRoute(scheduleOne, "PATCH", { id: a.shootDay.id }, { holdStatus: "confirmed" }),
      ];
      for (const res of edits) assert.equal(res.status, 500, JSON.stringify(res.body));
      // The app's other project doors: close, duplicate (with its deliverables) and the assistant.
      assert.equal((await callRoute(closeProject, "POST", { id: a.project.id })).status, 500);
      assert.equal((await callRoute(duplicateProject, "POST", { id: a.project.id }, { title: "Should not exist" })).status, 500);
      await assert.rejects(buildAssistantApprovalExecutors({ projectId: a.project.id, baseUrl: "http://localhost" }).update_project_fields({ updates: { title: "Should not stick" } }));
      await assert.rejects(async () => buildProjectAssistantTools({ projectId: a.project.id, tenantId: a.tenant.id }).update_project_fields.execute!({ agency: "Should not stick" }, { toolCallId: "call-1", messages: [] }));
      await assert.rejects(review.createLinkVersion({ deliverableId: a.deliverable.id, url: "https://vimeo.com/333333333", uploadedByUserId: null, uploadedByName: "Editor" }));
      const note = parseReviewNoteInput({ body: "Should not exist" }, { durationMs: null, allowInternal: false });
      assert.ok(note.ok);
      await assert.rejects(review.addNote(a.version.id, note.note, { kind: "CLIENT", name: "Client" }));
      await assert.rejects(review.decideVersion(a.version.id, "APPROVED", "Client"));
    });

    // API writes: 500, nothing saved.
    const apiEdits = [
      await call("PATCH", `/api/v1/projects/${a.project.id}`, { token, body: { name: "Should not stick" } }),
      await call("POST", `/api/v1/projects/${a.project.id}/deliverables`, { token, body: { title: "Should not exist" } }),
      await call("PATCH", `/api/v1/deliverables/${a.deliverable.id}`, { token, body: { status: "APPROVED" } }),
      await call("POST", `/api/v1/deliverables/${a.deliverable.id}/versions`, { token, body: { url: "https://vimeo.com/444444444" } }),
      await call("POST", `/api/v1/versions/${a.version.id}/notes`, { token, body: { body: "Nope", author_kind: "CLIENT", author_name: "Client" } }),
    ];
    for (const res of apiEdits) assert.equal(res.status, 500, JSON.stringify(res.body));

    assert.deepEqual(await state(), before, "no write survived its failed delivery");

    // Control: without the trigger the same write saves, with its delivery.
    await sql.query(`DROP TRIGGER refuse_webhook_delivery ON "WebhookDelivery"`);
    const ok = await call("PATCH", `/api/v1/deliverables/${a.deliverable.id}`, { token, body: { status: "APPROVED" } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const after = await state();
    assert.equal(after.status, "APPROVED");
    assert.equal(after.deliveries, 1);
  } finally {
    if (sqlOpen) await sql.end().catch(() => {});
    await loader.cleanup();
    await env.prisma.$disconnect();
    await db.stop();
  }
});
