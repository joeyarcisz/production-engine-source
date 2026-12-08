/**
 * The app's other doors to the seven REST-era events (FR-013).
 *
 * webhook-events.test.ts covers the service and review-room paths. This suite
 * covers every remaining app write to a project, a deliverable or a shoot day,
 * and pins the judgment on each one:
 *
 * - A producer's change to a project fires project_updated: the assistant's
 *   approved field update, its update_project_fields and update_primary_contact
 *   tools, and wrap close and reopen. The phase guidance override queues it
 *   too, though guidance is advisory today and the route never gets that far.
 * - Deliverables made alongside a new project fire deliverable_created, one per
 *   deliverable: a brief promoted to a project, and a duplicated project.
 * - Bookkeeping fires nothing. A share link, a soft delete and its restore
 *   change no field the v1 project shows. The portal media route cannot move a
 *   deliverable's status, so it never fires deliverable_status_changed.
 *
 * Exempt by reading, not tested here: the QuickBooks class id
 * (lib/quickbooks-items.ts) and the Google Calendar event id
 * (lib/schedule-calendar-sync.ts) are sync cursors; the scope response's
 * updatedAt touch (lib/project-client-scope-response.ts) is a timestamp; an
 * estimate acceptance on an existing project writes only the brief link and
 * scenario key (lib/estimate-response.ts), none of them in the v1 shape; and
 * the example seeds run at signup, before a workspace can have an endpoint.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { bootApiV1, seedWorkspace } from "./harness";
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

test("every other app write to a project or deliverable queues its event, and bookkeeping queues none", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant } = env;
  const loader = await appRouteLoader();
  try {
    const { V1_WEBHOOK_PAYLOADS } = await import("../../../lib/api-v1/webhook-payloads");
    const a = await seedWorkspace(prisma, "whapp-a");
    (globalThis as Record<string, unknown>).__parityUser = {
      id: a.adminUserId,
      email: "admin@whapp-a.test",
      name: "Events Admin",
      role: "admin",
      permissions: [],
      dashboardVariant: null,
      producerOsEnabled: false,
      tenantId: a.tenant.id,
      accessibleProjectIds: null,
    };
    const scope = { tenantId: a.tenant.id, userId: a.adminUserId };
    const all = await prisma.webhookEndpoint.create({
      data: { tenantId: a.tenant.id, name: "Everything new", kind: "webhook", urlEncrypted: Buffer.from("x"), urlHost: "hooks.example.com", events: [...NEW_EVENTS], enabled: true },
    });

    async function queued() {
      const rows = await prisma.webhookDelivery.findMany({ orderBy: { createdAt: "asc" }, select: { endpointId: true, event: true, payload: true } });
      await prisma.webhookDelivery.deleteMany({});
      return rows.filter((row) => row.endpointId === all.id);
    }

    /** The data of every `event` delivery, each checked against its v1 shape. */
    function dataOf(rows: Awaited<ReturnType<typeof queued>>, event: (typeof NEW_EVENTS)[number], label: string) {
      return rows
        .filter((row) => row.event === event)
        .map((row) => {
          const payload = row.payload as { event: string; data: Record<string, unknown> };
          const parsed = V1_WEBHOOK_PAYLOADS[event].safeParse(payload.data);
          assert.ok(parsed.success, `${label}: ${event} data is not its v1 shape: ${parsed.success ? "" : parsed.error.message}`);
          return payload.data;
        });
    }

    /** Exactly one project_updated for the seeded project, and nothing else. */
    async function expectProjectUpdated(label: string) {
      const rows = await queued();
      assert.deepEqual(rows.map((row) => row.event), ["project_updated"], `${label}: expected one project_updated`);
      const [data] = dataOf(rows, "project_updated", label);
      assert.equal(data!.id, a.project.id);
      return data!;
    }

    await queued();

    /* ---------------- project_updated from the assistant ---------------- */
    const { buildAssistantApprovalExecutors } = await import("../../../lib/assistant-approval-executors");
    await withTenant(scope, async () => {
      const executors = buildAssistantApprovalExecutors({ projectId: a.project.id, baseUrl: "http://localhost" });
      const result = (await executors.update_project_fields({ updates: { title: "Spring Spot (approved)" } })) as { ok?: boolean };
      assert.equal(result.ok, true, JSON.stringify(result));
    });
    assert.equal((await expectProjectUpdated("approved assistant update")).name, "Spring Spot (approved)");

    const { buildProjectAssistantTools } = await import("../../../lib/project-assistant-tools");
    const tools = buildProjectAssistantTools({ projectId: a.project.id, tenantId: a.tenant.id });
    const toolOptions = { toolCallId: "call-1", messages: [] };
    await withTenant(scope, async () => {
      const result = (await tools.update_project_fields.execute!({ name: "Spring Spot (assistant)", agency: "Agency X" }, toolOptions)) as { ok: boolean };
      assert.equal(result.ok, true);
    });
    const assistantEdit = await expectProjectUpdated("assistant update_project_fields");
    assert.equal(assistantEdit.name, "Spring Spot (assistant)");
    assert.equal(assistantEdit.agency, "Agency X");

    await withTenant(scope, async () => {
      const result = (await tools.update_primary_contact.execute!({ contactId: null }, toolOptions)) as { ok: boolean };
      assert.equal(result.ok, true);
    });
    assert.equal((await expectProjectUpdated("assistant update_primary_contact")).contact_id, null);

    /* ---------------- project_updated from the phase override and wrap ---------------- */
    // The phase guidance override also queues project_updated, but it cannot
    // be reached today: phase guidance is advisory only, so canAdvancePhase
    // always allows the move and the override route answers 400 first.
    const override = await loader.load("app/api/production/projects/[id]/phase-gate/override/route.ts");
    await withTenant(scope, async () => {
      const res = await callRoute(override, "POST", { id: a.project.id }, { targetPhase: "wrap", reason: "Client moved the shoot, wrapping early" });
      assert.equal(res.status, 400, "guidance allows every move, so the override writes nothing");
    });
    assert.deepEqual(await queued(), []);

    const close = await loader.load("app/api/wrap/projects/[id]/close/route.ts");
    await withTenant(scope, async () => {
      const res = await callRoute(close, "POST", { id: a.project.id });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });
    const closed = await expectProjectUpdated("wrap close");
    assert.equal(closed.status, "closed");
    assert.equal(closed.phase, "closed");

    const reopen = await loader.load("app/api/wrap/projects/[id]/reopen/route.ts");
    await withTenant(scope, async () => {
      const res = await callRoute(reopen, "POST", { id: a.project.id });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });
    const reopened = await expectProjectUpdated("wrap reopen");
    assert.equal(reopened.status, "wrap");
    assert.equal(reopened.phase, "wrap");

    /* ---------------- project bookkeeping: nothing ---------------- */
    const share = await loader.load("app/api/production/projects/[id]/book/share/route.ts");
    const projectOne = await loader.load("app/api/production/projects/[id]/route.ts");
    const restore = await loader.load("app/api/production/projects/[id]/restore/route.ts");
    await withTenant(scope, async () => {
      assert.equal((await callRoute(share, "POST", { id: a.project.id }, { expiry: "7d" })).status, 200);
      assert.equal((await callRoute(share, "DELETE", { id: a.project.id })).status, 200);
      assert.equal((await callRoute(projectOne, "DELETE", { id: a.project.id })).status, 200);
      assert.equal((await callRoute(restore, "POST", { id: a.project.id })).status, 200);
    });
    assert.deepEqual(await queued(), [], "a share link, a soft delete and a restore change no v1 project field");

    /* ---------------- the portal media route never moves a status ---------------- */
    const deliverable = await prisma.deliverable.create({
      data: { tenantId: a.tenant.id, projectId: a.project.id, title: "Hero :30", status: "IN_EDIT" },
    });
    const media = await loader.load("app/api/admin/portal/[projectId]/deliverables/[deliverableId]/media/route.ts");
    await withTenant(scope, async () => {
      const res = await callRoute(
        media,
        "PATCH",
        { projectId: a.project.id, deliverableId: deliverable.id },
        { externalUrl: "https://vimeo.com/333333333", clientVisible: true, status: "APPROVED" },
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.status, "IN_EDIT", "the media route ignores a status in its body");
    });
    assert.deepEqual(await queued(), [], "a media or visibility change is not a status change");

    /* ---------------- deliverable_created from a promoted brief ---------------- */
    const brief = await prisma.brief.create({
      data: { tenantId: a.tenant.id, clientId: a.client.id, title: "Fall launch", rawText: "Two social cuts" },
    });
    const snapshot = await prisma.scopeSnapshot.create({
      data: { tenantId: a.tenant.id, briefId: brief.id, version: 1, status: "READY", payload: {}, summary: "Two cuts" },
    });
    await prisma.deliverableMatrix.create({
      data: {
        tenantId: a.tenant.id,
        scopeSnapshotId: snapshot.id,
        rows: [
          { platform: "Instagram", aspect: "9:16", runtime: ":15", language: "EN", versions: 1, legalCopy: "" },
          { platform: "YouTube", aspect: "16:9", runtime: ":30", language: "EN", versions: 1, legalCopy: "" },
        ],
      },
    });
    const promote = await loader.load("app/api/scope-engine/briefs/[id]/promote/route.ts");
    let promotedId = "";
    await withTenant(scope, async () => {
      const res = await callRoute(promote, "POST", { id: brief.id });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      promotedId = res.body.projectId;
    });
    let rows = await queued();
    let created = dataOf(rows, "deliverable_created", "promoted brief");
    assert.equal(created.length, 2, `one deliverable_created per deliverable, got ${rows.map((row) => row.event).join(", ")}`);
    assert.deepEqual(created.map((d) => d.project_id), [promotedId, promotedId]);
    assert.deepEqual(created.map((d) => d.title).sort(), ["Instagram :15", "YouTube :30"]);
    assert.ok(!rows.some((row) => row.event === "project_updated"), "a new project is not also an update");

    /* ---------------- deliverable_created from a duplicated project ---------------- */
    const duplicate = await loader.load("app/api/production/projects/[id]/duplicate/route.ts");
    let copyId = "";
    await withTenant(scope, async () => {
      const res = await callRoute(duplicate, "POST", { id: a.project.id }, { title: "Spring Spot copy" });
      assert.ok(res.status === 200 || res.status === 201, JSON.stringify(res.body));
      copyId = res.body.id ?? res.body.projectId ?? res.body.project?.id;
    });
    rows = await queued();
    created = dataOf(rows, "deliverable_created", "duplicated project");
    const sourceDeliverables = await prisma.deliverable.count({ where: { projectId: a.project.id } });
    assert.ok(sourceDeliverables >= 1);
    assert.equal(created.length, sourceDeliverables, "one deliverable_created per copied deliverable");
    assert.ok(created.every((d) => d.project_id === copyId), "each names the new project");
    assert.ok(!rows.some((row) => row.event === "project_updated"));

    await withTenant(scope, async () => {
      const res = await callRoute(duplicate, "POST", { id: a.project.id }, { title: "No deliverables copy", copyDeliverables: false });
      assert.ok(res.status === 200 || res.status === 201, JSON.stringify(res.body));
    });
    assert.ok(!(await queued()).some((row) => row.event === "deliverable_created"), "nothing copied, nothing announced");
  } finally {
    await loader.cleanup();
    await db.stop();
  }
});
