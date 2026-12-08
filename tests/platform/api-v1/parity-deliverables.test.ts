/**
 * Parity snapshot for the app's deliverable create and update routes (T101,
 * FR-012). Written against the inline route handlers before the service
 * extraction, and kept green after it.
 *
 * What the app does today, pinned: create appends to the end of the list and
 * answers a deleted or closed job as not found; update refuses a closed job
 * with the 409 every closed-job write gives; a status is stored as sent, with
 * no rollup from the review versions underneath; and neither write logs an
 * activity row (only API writes do, FR-011).
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bootApiV1, seedWorkspace } from "./harness";
import { appRouteLoader, callRoute } from "./app-routes";

test("deliverable create and update through the app routes behave as pinned", async (t) => {
  const env = await bootApiV1(t);
  if (!env) return;
  const { db, prisma, withTenant } = env;
  const loader = await appRouteLoader();
  try {
    const a = await seedWorkspace(prisma, "parity-del-a");
    const b = await seedWorkspace(prisma, "parity-del-b");
    const list = await loader.load("app/api/production/projects/[id]/deliverables/route.ts");
    const one = await loader.load("app/api/production/projects/[id]/deliverables/[delId]/route.ts");
    const activityCount = () => prisma.activity.count({ where: { tenantId: a.tenant.id } });

    await withTenant({ tenantId: a.tenant.id }, async () => {
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const closedJob = await prisma.project.create({
        data: { tenantId: a.tenant.id, clientId: a.client.id, name: "Closed job", phase: "closed", status: "closed", closedAt, deletedAt: closedAt },
      });
      const closedDeliverable = await prisma.deliverable.create({ data: { tenantId: a.tenant.id, projectId: closedJob.id, title: "Closed cut" } });
      const activitiesBefore = await activityCount();

      /* ---------------- create ---------------- */
      const created = await callRoute(list, "POST", { id: a.project.id }, {
        title: "  Cutdown :15 ",
        description: " Social cut ",
        format: " 9x16 ",
        clientVisible: true,
        dueDate: "2026-12-05",
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.title, "Cutdown :15");
      assert.equal(created.body.description, "Social cut");
      assert.equal(created.body.format, "9x16");
      assert.equal(created.body.status, "NOT_STARTED");
      assert.equal(created.body.clientVisible, true);
      assert.equal(created.body.dueDate, "2026-12-05T00:00:00.000Z");
      assert.equal(created.body.projectId, a.project.id);
      assert.equal(created.body.tenantId, a.tenant.id);
      assert.equal(created.body.sortOrder, 1, "appended after the seeded deliverable");
      assert.deepEqual(
        Object.keys(created.body).sort(),
        Object.keys(await prisma.deliverable.findUniqueOrThrow({ where: { id: created.body.id } })).sort(),
        "the response is the stored row",
      );

      const hidden = await callRoute(list, "POST", { id: a.project.id }, { title: "Hidden", status: "IN_EDIT", sortOrder: 7 });
      assert.equal(hidden.status, 201);
      assert.equal(hidden.body.clientVisible, false, "client_visible defaults off");
      assert.equal(hidden.body.status, "IN_EDIT");
      assert.equal(hidden.body.sortOrder, 7);

      assert.deepEqual(await callRoute(list, "POST", { id: a.project.id }, { title: "  " }), { status: 400, body: { error: "title is required" } });
      for (const projectId of [a.deletedProject.id, closedJob.id, b.project.id]) {
        assert.deepEqual(await callRoute(list, "POST", { id: projectId }, { title: "Nope" }), { status: 404, body: { error: "Project not found" } });
      }

      /* ---------------- update ---------------- */
      // The seeded deliverable is IN_REVIEW with a version under it. A status
      // sent by hand is stored as sent.
      const moved = await callRoute(one, "PATCH", { id: a.project.id, delId: a.deliverable.id }, { status: "NOT_STARTED", title: " Hero :30 v2 ", clientVisible: false });
      assert.equal(moved.status, 200, JSON.stringify(moved.body));
      assert.equal(moved.body.status, "NOT_STARTED");
      assert.equal(moved.body.title, "Hero :30 v2");
      assert.equal(moved.body.clientVisible, false);
      assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: a.deliverable.id } })).status, "NOT_STARTED", "no rollup overrides it");

      const dated = await callRoute(one, "PATCH", { id: a.project.id, delId: a.deliverable.id }, { dueDate: null, externalUrl: " https://example.test/cut " });
      assert.equal(dated.status, 200);
      assert.equal(dated.body.dueDate, null);
      assert.equal(dated.body.externalUrl, "https://example.test/cut");

      assert.deepEqual(
        await callRoute(one, "PATCH", { id: closedJob.id, delId: closedDeliverable.id }, { title: "Reopened?" }),
        { status: 409, body: { error: "Project is closed. Reopen it to edit a deliverable." } },
      );
      assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: closedDeliverable.id } })).title, "Closed cut");
      assert.deepEqual(await callRoute(one, "PATCH", { id: a.project.id, delId: b.deliverable.id }, { title: "Nope" }), { status: 404, body: { error: "Not found" } });
      assert.deepEqual(await callRoute(one, "PATCH", { id: a.project.id, delId: closedDeliverable.id }, { title: "Nope" }), { status: 404, body: { error: "Not found" } });

      assert.equal(await activityCount(), activitiesBefore, "app deliverable writes log no activity row");
    });
  } finally {
    await loader.cleanup();
    await db.stop();
  }
});
