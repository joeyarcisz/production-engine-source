/**
 * Parity snapshot for the app's project create and update routes (T101,
 * FR-012). Written against the inline route handlers before the service
 * extraction, and kept green after it: the response, the closed-project
 * refusal, the tenant check on a linked contact and the activity row are the
 * same whether the write runs inline or through lib/services/projects.ts.
 *
 * Also pins the values the app's own project forms offer (FR-024): the REST
 * API accepts only these for status and phase.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";
import { appRouteLoader, callRoute } from "./app-routes";

test("project create and update through the app routes behave as pinned", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant } = env;
  const loader = await appRouteLoader();
  try {
    const a = await seedWorkspace(prisma, "parity-proj-a");
    const b = await seedWorkspace(prisma, "parity-proj-b");
    (globalThis as Record<string, unknown>).__parityUser = {
      id: a.adminUserId,
      email: "admin@parity-proj-a.test",
      name: "Parity Admin",
      role: "admin",
      permissions: [],
      dashboardVariant: null,
      producerOsEnabled: false,
      tenantId: a.tenant.id,
      accessibleProjectIds: null,
    };
    const list = await loader.load("app/api/production/projects/route.ts");
    const one = await loader.load("app/api/production/projects/[id]/route.ts");
    const projectActivities = (projectId: string) =>
      prisma.activity.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { type: true, action: true, description: true, metadata: true } });

    await withTenant({ tenantId: a.tenant.id }, async () => {
      /* ---------------- create ---------------- */
      const created = await callRoute(list, "POST", {}, {
        title: "  Parity Spot  ",
        status: "production",
        description: " Two days in studio ",
        startDate: "2026-11-02",
        endDate: "2026-11-03",
        budgetLow: 1000,
        budgetHigh: 2500.5,
        agency: " North Agency ",
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const unassigned = await prisma.client.findFirstOrThrow({ where: { tenantId: a.tenant.id, isDefault: true } });
      assert.equal(created.body.title, "Parity Spot");
      assert.equal(created.body.name, "Parity Spot");
      assert.equal(created.body.status, "production");
      assert.equal(created.body.phase, null, "create does not set a phase");
      assert.equal(created.body.clientId, unassigned.id, "a new project lands on the Unassigned client");
      assert.equal(created.body.contactId, null);
      assert.equal(created.body.description, "Two days in studio");
      assert.equal(created.body.agency, "North Agency");
      assert.equal(created.body.startDate, "2026-11-02T00:00:00.000Z");
      assert.equal(created.body.endDate, "2026-11-03T00:00:00.000Z");
      assert.equal(created.body.budgetLow, 1000);
      assert.equal(created.body.budgetHigh, 2500.5);
      const row = await prisma.project.findUniqueOrThrow({ where: { id: created.body.id }, include: { boards: true } });
      assert.equal(row.budgetLowCents, 100_000);
      assert.equal(row.budgetHighCents, 250_050);
      assert.deepEqual(row.boards.map((board) => board.title), ["Parity Spot"], "a new project gets one board");
      assert.deepEqual(await projectActivities(created.body.id), [
        { type: "created", action: null, description: 'Created project "Parity Spot"', metadata: null },
      ]);

      // Default status.
      const plain = await callRoute(list, "POST", {}, { title: "Plain" });
      assert.equal(plain.status, 201);
      assert.equal(plain.body.status, "pre_production");

      // Validation.
      const untitled = await callRoute(list, "POST", {}, {});
      assert.deepEqual(untitled, { status: 400, body: { error: "Title is required" } });
      const badStatus = await callRoute(list, "POST", {}, { title: "Bad", status: "bogus" });
      assert.equal(badStatus.status, 400);

      // Another workspace's contact is not found, and nothing is written.
      const before = await prisma.project.count({ where: { tenantId: a.tenant.id } });
      const foreign = await callRoute(list, "POST", {}, { title: "Foreign", contactId: b.contact.id });
      assert.deepEqual(foreign, { status: 404, body: { error: "Not found" } });
      assert.equal(await prisma.project.count({ where: { tenantId: a.tenant.id } }), before);

      // An existing contact links; a new inline contact is created and logged.
      const linked = await callRoute(list, "POST", {}, { title: "Linked", contactId: a.contact.id });
      assert.equal(linked.status, 201);
      assert.equal(linked.body.contactId, a.contact.id);
      const inline = await callRoute(list, "POST", {}, { title: "Inline", newContact: { name: "Dana Reyes", company: "Northstar" } });
      assert.equal(inline.status, 201);
      const newContact = await prisma.contact.findFirstOrThrow({ where: { id: inline.body.contactId } });
      assert.equal(newContact.name, "Dana Reyes");
      const contactActivity = await prisma.activity.findFirstOrThrow({ where: { contactId: newContact.id } });
      assert.equal(contactActivity.action, "project_contact_created");
      assert.equal(contactActivity.type, "created");

      /* ---------------- update ---------------- */
      const renamed = await callRoute(one, "PATCH", { id: a.project.id }, { title: "Renamed Spot", phase: "shoot" });
      assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
      assert.equal(renamed.body.title, "Renamed Spot");
      assert.equal(renamed.body.phase, "shoot");
      assert.ok(renamed.body.phaseGate && typeof renamed.body.phaseGate === "object", "a phase move returns its guidance");
      assert.ok("directorPerson" in renamed.body);
      const phaseRows = await projectActivities(a.project.id);
      assert.equal(phaseRows.length, 1);
      assert.equal(phaseRows[0]!.description, "Phase moved: pre_pro to shoot");
      assert.equal(phaseRows[0]!.action, "phase_change");
      const phaseMeta = phaseRows[0]!.metadata as Record<string, unknown>;
      assert.equal(phaseMeta.from, "pre_pro");
      assert.equal(phaseMeta.to, "shoot");
      assert.equal(phaseMeta.advisoryOnly, true);
      assert.deepEqual(phaseMeta.acknowledgedRisks, []);

      const described = await callRoute(one, "PATCH", { id: a.project.id }, { description: " New brief ", startDate: null, contactId: null });
      assert.equal(described.status, 200);
      assert.equal(described.body.description, "New brief");
      assert.equal(described.body.startDate, null);
      assert.equal(described.body.contactId, null);
      assert.equal(described.body.phaseGate, undefined, "no phase move, no guidance");
      const updateRows = await projectActivities(a.project.id);
      assert.deepEqual(updateRows[1], { type: "updated", action: null, description: "Updated project", metadata: null });

      // Status and phase accept every enum value, the closing ones included.
      const closedByPhase = await callRoute(one, "PATCH", { id: a.project.id }, { phase: "closed", status: "wrap" });
      assert.equal(closedByPhase.status, 200);
      assert.equal(closedByPhase.body.phase, "closed");
      assert.equal(closedByPhase.body.status, "wrap");
      assert.equal((await prisma.project.findUniqueOrThrow({ where: { id: a.project.id } })).deletedAt, null, "a phase alone does not close the job");

      // Refusals: invalid body, a deleted or closed job, another workspace's
      // project or contact. None of them writes.
      assert.equal((await callRoute(one, "PATCH", { id: a.project.id }, { status: "bogus" })).status, 400);
      assert.deepEqual(await callRoute(one, "PATCH", { id: a.deletedProject.id }, { title: "Nope" }), { status: 404, body: { error: "Not found" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const closedJob = await prisma.project.create({
        data: { tenantId: a.tenant.id, clientId: a.client.id, name: "Closed job", phase: "closed", status: "closed", closedAt, deletedAt: closedAt },
      });
      assert.deepEqual(await callRoute(one, "PATCH", { id: closedJob.id }, { title: "Nope" }), { status: 404, body: { error: "Not found" } });
      assert.deepEqual(await callRoute(one, "PATCH", { id: b.project.id }, { title: "Nope" }), { status: 404, body: { error: "Not found" } });
      const foreignContact = await callRoute(one, "PATCH", { id: a.project.id }, { title: "Leaky", contactId: b.contact.id });
      assert.deepEqual(foreignContact, { status: 404, body: { error: "Not found" } });
      const after = await prisma.project.findUniqueOrThrow({ where: { id: a.project.id } });
      assert.equal(after.name, "Renamed Spot");
      assert.equal((await projectActivities(a.project.id)).length, 3, "a refused write logs nothing");
    });
  } finally {
    delete (globalThis as Record<string, unknown>).__parityUser;
    await loader.cleanup();
    await db.stop();
  }
});

test("the app's project forms offer these statuses and phases (FR-024)", async () => {
  const { PROJECT_STATUSES } = await import("../../../lib/production-types");
  const { ALL_PHASES } = await import("../../../lib/project-phase");
  assert.deepEqual(
    PROJECT_STATUSES.map((status) => status.value),
    ["pre_production", "production", "post_production", "wrap", "closed", "archived"],
  );
  assert.deepEqual(ALL_PHASES, ["brief", "scope_bid", "awarded", "pre_pro", "shoot", "post", "wrap", "closed"]);
});
