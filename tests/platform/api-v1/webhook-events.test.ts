/**
 * The seven REST-era webhook events (T201, FR-013, FR-022).
 *
 * Each change queues exactly one delivery per subscribed endpoint, whichever
 * door it came through: the app's own routes and review room code, or the
 * REST API. The payload's `data` is the v1 shape of the record, checked here
 * against its strict schema, so it carries no money and nothing the API
 * itself would not return. deliverable_status_changed fires only when the
 * status really moves, an internal review note is never announced, and an
 * endpoint hears only the events it subscribed to, in its own workspace.
 *
 * That the delivery row commits or rolls back with the write is proven
 * against real Postgres in webhook-events-atomicity.integration.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { ALL_READ_SCOPES, ALL_WRITE_SCOPES, bootApiV1, seedWorkspace } from "./harness";
import { appRouteLoader, callRoute } from "./app-routes";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

const NEW_EVENTS = [
  "project_updated",
  "deliverable_created",
  "deliverable_status_changed",
  "deliverable_version_created",
  "review_note_created",
  "schedule_day_created",
  "schedule_day_updated",
] as const;

test("each new event is queued once per change, from app writes and API writes alike", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant, call, makeToken, resetWriteBurst } = env;
  const loader = await appRouteLoader();
  try {
    const { V1_WEBHOOK_PAYLOADS } = await import("../../../lib/api-v1/webhook-payloads");
    const { API_SUBSCRIBABLE_EVENTS } = await import("../../../lib/webhook-events");
    assert.deepEqual([...API_SUBSCRIBABLE_EVENTS].sort(), [...NEW_EVENTS].sort(), "exactly the seven events are subscribable through the API");
    assert.deepEqual(Object.keys(V1_WEBHOOK_PAYLOADS).sort(), [...NEW_EVENTS].sort());

    const a = await seedWorkspace(prisma, "whev-a");
    const b = await seedWorkspace(prisma, "whev-b");
    (globalThis as Record<string, unknown>).__parityUser = {
      id: a.adminUserId,
      email: "admin@whev-a.test",
      name: "Events Admin",
      role: "admin",
      permissions: [],
      dashboardVariant: null,
      producerOsEnabled: false,
      tenantId: a.tenant.id,
      accessibleProjectIds: null,
    };
    const { token } = await makeToken(a.tenant.id, a.adminUserId, "Shade sync", [...ALL_READ_SCOPES, ...ALL_WRITE_SCOPES]);

    const endpoint = (tenantId: string, name: string, events: string[], enabled = true) =>
      prisma.webhookEndpoint.create({
        data: { tenantId, name, kind: "webhook", urlEncrypted: Buffer.from("x"), urlHost: "hooks.example.com", events, enabled },
      });
    const all = await endpoint(a.tenant.id, "Everything new", [...NEW_EVENTS]);
    const statusOnly = await endpoint(a.tenant.id, "Status only", ["deliverable_status_changed"]);
    const off = await endpoint(a.tenant.id, "Paused", [...NEW_EVENTS], false);
    const otherWorkspace = await endpoint(b.tenant.id, "Workspace B", [...NEW_EVENTS]);

    /** Every delivery queued since the last call, cleared as it is read. */
    async function queued() {
      const rows = await prisma.webhookDelivery.findMany({ orderBy: { createdAt: "asc" }, select: { endpointId: true, event: true, payload: true } });
      await prisma.webhookDelivery.deleteMany({});
      return rows;
    }

    /**
     * Exactly one delivery of `event` for the all-events endpoint, none for
     * the paused endpoint or workspace B, and a payload whose data is the v1
     * shape. Returns the data.
     */
    function expectOne(rows: Awaited<ReturnType<typeof queued>>, event: (typeof NEW_EVENTS)[number], label: string) {
      const mine = rows.filter((row) => row.endpointId === all.id && row.event === event);
      assert.equal(mine.length, 1, `${label}: one ${event} delivery, got ${mine.length} (${rows.map((row) => row.event).join(", ")})`);
      assert.ok(!rows.some((row) => row.endpointId === off.id), `${label}: a paused endpoint got a delivery`);
      assert.ok(!rows.some((row) => row.endpointId === otherWorkspace.id), `${label}: another workspace's endpoint got a delivery`);
      const payload = mine[0]!.payload as { event: string; occurredAt: string; summary: string; data: Record<string, unknown> };
      assert.equal(payload.event, event);
      assert.ok(!Number.isNaN(Date.parse(payload.occurredAt)));
      assert.ok(payload.summary.length > 0);
      const parsed = V1_WEBHOOK_PAYLOADS[event].safeParse(payload.data);
      assert.ok(parsed.success, `${label}: ${event} data is not its v1 shape: ${parsed.success ? "" : parsed.error.message}`);
      return payload.data;
    }

    const projectOne = await loader.load("app/api/production/projects/[id]/route.ts");
    const deliverableList = await loader.load("app/api/production/projects/[id]/deliverables/route.ts");
    const deliverableOne = await loader.load("app/api/production/projects/[id]/deliverables/[delId]/route.ts");
    const scheduleList = await loader.load("app/api/production/schedule/route.ts");
    const scheduleOne = await loader.load("app/api/production/schedule/[id]/route.ts");

    await queued();

    /* ---------------- project_updated ---------------- */
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const res = await callRoute(projectOne, "PATCH", { id: a.project.id }, { title: "Spring Spot v2" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });
    let rows = await queued();
    let data = expectOne(rows, "project_updated", "app project edit");
    assert.equal(data.id, a.project.id);
    assert.equal(data.name, "Spring Spot v2");
    assert.equal(rows.length, 1, "a project edit queues nothing else");

    const apiProject = await call("PATCH", `/api/v1/projects/${a.project.id}`, { token, body: { phase: "shoot" } });
    assert.equal(apiProject.status, 200, JSON.stringify(apiProject.body));
    rows = await queued();
    data = expectOne(rows, "project_updated", "API project edit");
    assert.equal(data.phase, "shoot");
    assert.equal(rows.length, 1);

    // A new project announces project_created (UI-only), never project_updated.
    const apiNewProject = await call("POST", "/api/v1/projects", { token, body: { name: "New job" } });
    assert.equal(apiNewProject.status, 201, JSON.stringify(apiNewProject.body));
    rows = await queued();
    assert.ok(!rows.some((row) => row.event === "project_updated"), "a create does not also fire project_updated");

    /* ---------------- deliverable_created ---------------- */
    let appDeliverableId = "";
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const res = await callRoute(deliverableList, "POST", { id: a.project.id }, { title: "Cutdown :15", status: "IN_EDIT" });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      appDeliverableId = res.body.id;
    });
    rows = await queued();
    data = expectOne(rows, "deliverable_created", "app deliverable create");
    assert.equal(data.id, appDeliverableId);
    assert.equal(data.status, "IN_EDIT");
    assert.equal(rows.length, 1, "a create is not also a status change");

    await resetWriteBurst();
    const apiDeliverable = await call("POST", `/api/v1/projects/${a.project.id}/deliverables`, { token, body: { title: "Bumper :06" } });
    assert.equal(apiDeliverable.status, 201, JSON.stringify(apiDeliverable.body));
    rows = await queued();
    data = expectOne(rows, "deliverable_created", "API deliverable create");
    assert.equal(data.id, apiDeliverable.body.id);
    assert.equal(rows.length, 1);

    /* ---------------- deliverable_status_changed ---------------- */
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const res = await callRoute(deliverableOne, "PATCH", { id: a.project.id, delId: appDeliverableId }, { status: "IN_REVIEW" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });
    rows = await queued();
    data = expectOne(rows, "deliverable_status_changed", "app status change");
    assert.equal(data.status, "IN_REVIEW");
    assert.equal(data.previous_status, "IN_EDIT");
    assert.equal(rows.filter((row) => row.endpointId === statusOnly.id).length, 1, "the status-only endpoint hears it");
    assert.equal(rows.length, 2);

    // Same status again, or another field only: no status event.
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      await callRoute(deliverableOne, "PATCH", { id: a.project.id, delId: appDeliverableId }, { status: "IN_REVIEW" });
      await callRoute(deliverableOne, "PATCH", { id: a.project.id, delId: appDeliverableId }, { title: "Cutdown :15 v2" });
    });
    assert.deepEqual(await queued(), [], "no status change, no event");

    const apiStatus = await call("PATCH", `/api/v1/deliverables/${apiDeliverable.body.id}`, { token, body: { status: "APPROVED" } });
    assert.equal(apiStatus.status, 200, JSON.stringify(apiStatus.body));
    rows = await queued();
    data = expectOne(rows, "deliverable_status_changed", "API status change");
    assert.equal(data.previous_status, "NOT_STARTED");
    assert.equal(data.status, "APPROVED");
    const sameStatus = await call("PATCH", `/api/v1/deliverables/${apiDeliverable.body.id}`, { token, body: { status: "APPROVED", title: "Bumper :06 final" } });
    assert.equal(sameStatus.status, 200);
    assert.deepEqual(await queued(), [], "an API edit that keeps the status queues nothing");

    /* ---------------- deliverable_version_created ---------------- */
    // The review room's Add a link (app) and the API both run createLinkVersion.
    const review = await import("../../../lib/review-space-server");
    let appVersionId = "";
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const version = await review.createLinkVersion({ deliverableId: appDeliverableId, url: "https://vimeo.com/111111111", uploadedByUserId: a.adminUserId, uploadedByName: "Editor" });
      appVersionId = version.id;
    });
    rows = await queued();
    data = expectOne(rows, "deliverable_version_created", "app link version");
    assert.equal(data.id, appVersionId);
    assert.equal(data.version_number, 1);
    assert.ok(!rows.some((row) => row.event === "deliverable_status_changed"), "already IN_REVIEW: no status event");
    assert.equal(rows.length, 1);

    const apiVersion = await call("POST", `/api/v1/deliverables/${apiDeliverable.body.id}/versions`, { token, body: { url: "https://vimeo.com/222222222" } });
    assert.equal(apiVersion.status, 201, JSON.stringify(apiVersion.body));
    rows = await queued();
    data = expectOne(rows, "deliverable_version_created", "API link version");
    assert.equal(data.id, apiVersion.body.id);
    const moved = expectOne(rows, "deliverable_status_changed", "a version reopens review");
    assert.equal(moved.previous_status, "APPROVED");
    assert.equal(moved.status, "IN_REVIEW");

    // A decision in the review room moves the status too.
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      await review.decideVersion(appVersionId, "APPROVED", "Client");
    });
    rows = await queued();
    data = expectOne(rows, "deliverable_status_changed", "review decision");
    assert.equal(data.status, "APPROVED");
    assert.equal(rows.filter((row) => row.endpointId === all.id).length, 1);

    /* ---------------- review_note_created ---------------- */
    const { parseReviewNoteInput } = await import("../../../lib/review-space");
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const clientNote = parseReviewNoteInput({ body: "Logo too small", timeMs: null, endTimeMs: null, parentId: null }, { durationMs: null, allowInternal: false });
      assert.ok(clientNote.ok);
      await review.addNote(appVersionId, clientNote.note, { kind: "CLIENT", name: "Client Reviewer" });
    });
    rows = await queued();
    data = expectOne(rows, "review_note_created", "app client note");
    assert.equal(data.body, "Logo too small");
    assert.equal(data.author_kind, "CLIENT");

    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const internal = parseReviewNoteInput({ body: "Team only", timeMs: null, endTimeMs: null, parentId: null, internal: true }, { durationMs: null, allowInternal: true });
      assert.ok(internal.ok);
      assert.equal(internal.note.internal, true);
      await review.addNote(appVersionId, internal.note, { kind: "TEAM", name: "Producer", userId: a.adminUserId });
    });
    assert.deepEqual(await queued(), [], "an internal note is never announced");

    const apiNote = await call("POST", `/api/v1/versions/${apiVersion.body.id}/notes`, { token, body: { body: "Music late", author_kind: "CLIENT", author_name: "Jordan" } });
    assert.equal(apiNote.status, 201, JSON.stringify(apiNote.body));
    rows = await queued();
    data = expectOne(rows, "review_note_created", "API note");
    assert.equal(data.id, apiNote.body.id);
    assert.equal(rows.length, 1);

    /* ---------------- schedule_day_created and schedule_day_updated ---------------- */
    let dayId = "";
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const res = await callRoute(scheduleList, "POST", {}, { projectId: a.project.id, date: "2026-10-22", startTime: "07:30", wrapTime: "18:00" });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      dayId = res.body.id;
    });
    rows = await queued();
    data = expectOne(rows, "schedule_day_created", "app shoot day create");
    assert.equal(data.id, dayId);
    assert.equal(data.date, "2026-10-22", "the workspace-local calendar day");
    assert.equal(data.call_time, "07:30");
    assert.equal(data.time_zone, "America/Chicago");
    assert.equal(rows.length, 1);

    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      const res = await callRoute(scheduleOne, "PATCH", { id: dayId }, { holdStatus: "confirmed", wrapTime: "19:00" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });
    rows = await queued();
    data = expectOne(rows, "schedule_day_updated", "app shoot day edit");
    assert.equal(data.hold_status, "confirmed");
    assert.equal(data.wrap_time, "19:00");
    assert.equal(rows.length, 1);

    // The call sheet editor's shoot-day update is a schedule change too.
    const shootDay = await import("../../../lib/shoot-day");
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      await shootDay.updateShootDay(a.shootDay.id, { startTime: "06:45" });
    });
    rows = await queued();
    data = expectOne(rows, "schedule_day_updated", "shoot day editor");
    assert.equal(data.id, a.shootDay.id);
    assert.equal(data.call_time, "06:45");
    assert.equal(rows.length, 1);

    // A call-sheet-only edit through the same editor leaves the shoot day alone.
    await withTenant({ tenantId: a.tenant.id, userId: a.adminUserId }, async () => {
      await shootDay.updateShootDay(a.shootDay.id, { weatherSummary: "Sunny" });
    });
    assert.deepEqual(await queued(), [], "a call-sheet-only edit is not a shoot day change");

    // Nothing in workspace B ever heard anything.
    assert.equal(await prisma.webhookDelivery.count({ where: { endpointId: otherWorkspace.id } }), 0);
  } finally {
    await loader.cleanup();
    await db.stop();
  }
});
