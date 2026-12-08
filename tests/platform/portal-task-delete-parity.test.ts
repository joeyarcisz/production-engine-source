import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("admin portal tasks expose GLM's project-bound DELETE contract", () => {
  const route = readFileSync(
    "app/api/admin/portal/[projectId]/tasks/[taskId]/route.ts",
    "utf8",
  );
  const helper = readFileSync("lib/portal-task-delete.ts", "utf8");

  assert.match(route, /async function DELETE_inner\(/);
  assert.match(route, /const denied = await authorizeRequest\(\)/);
  assert.match(route, /deletePortalTask\(projectId, taskId\)/);
  assert.match(route, /\{ error: "Task not found" \}, \{ status: 404 \}/);
  assert.match(route, /return NextResponse\.json\(\{ success: true \}\)/);
  assert.match(route, /DELETE \/api\/admin\/portal\/\[projectId\]\/tasks\/\[taskId\]/);
  assert.match(route, /export const DELETE = withTenantRoute\(DELETE_inner\)/);

  assert.match(helper, /where: \{ id: taskId, projectId \}/);
  assert.match(helper, /prisma\.portalTask\.delete/);
});

test("portal task deletion cannot cross projects or workspaces", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { deletePortalTask } = await import("../../lib/portal-task-delete");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "portal-task-delete-a", name: "Portal Task Delete A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "portal-task-delete-b", name: "Portal Task Delete B" },
    });
    const makeProject = async (tenantId: string, suffix: string) => {
      const client = await prismaUnsafe.client.create({
        data: { tenantId, name: `Portal Client ${suffix}` },
      });
      return prismaUnsafe.project.create({
        data: { tenantId, clientId: client.id, name: `Portal Project ${suffix}` },
      });
    };
    const projectA = await makeProject(tenantA.id, "A");
    const otherProjectA = await makeProject(tenantA.id, "A2");
    const projectB = await makeProject(tenantB.id, "B");
    const makeTask = (tenantId: string, projectId: string, title: string) =>
      prismaUnsafe.portalTask.create({
        data: {
          tenantId,
          projectId,
          title,
          createdBy: "producer",
          createdByName: "Producer",
          assignedTo: "client",
        },
      });
    const taskA = await makeTask(tenantA.id, projectA.id, "Delete me");
    const taskB = await makeTask(tenantB.id, projectB.id, "Foreign task");

    const asA = (projectId: string, taskId: string) =>
      withTenant({ tenantId: tenantA.id }, () =>
        deletePortalTask(projectId, taskId),
      );

    assert.equal(await asA(otherProjectA.id, taskA.id), false);
    assert.ok(await prismaUnsafe.portalTask.findUnique({ where: { id: taskA.id } }));
    assert.equal(await asA(projectB.id, taskB.id), false);
    assert.ok(await prismaUnsafe.portalTask.findUnique({ where: { id: taskB.id } }));
    assert.equal(await asA(projectA.id, taskA.id), true);
    assert.equal(await prismaUnsafe.portalTask.findUnique({ where: { id: taskA.id } }), null);
    assert.equal(await asA(projectA.id, taskA.id), false);
  } finally {
    await db.stop();
  }
});
