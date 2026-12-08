import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("Project Budget exposes GLM's complete tenant-wrapped DELETE contract", () => {
  const route = readFileSync(
    "app/api/production/projects/[id]/budget/route.ts",
    "utf8",
  );
  const helper = readFileSync("lib/project-budget-delete.ts", "utf8");

  assert.match(route, /async function DELETE_inner\(/);
  assert.match(route, /const authError = await authorizeRequest\(\)/);
  assert.match(route, /deleteProjectBudgetByProjectId\(id\)/);
  assert.match(route, /\{ error: "Not found" \}, \{ status: 404 \}/);
  assert.match(route, /return NextResponse\.json\(\{ success: true \}\)/);
  assert.match(route, /DELETE \/api\/production\/projects\/\[id\]\/budget/);
  assert.match(route, /export const DELETE = withTenantRoute\(DELETE_inner\)/);

  assert.match(helper, /prisma\.projectBudget\.findFirst/);
  assert.match(helper, /prisma\.projectBudget\.delete/);
});

test("deleting a budget stays in its tenant and preserves actualization history", async (t) => {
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
    const { deleteProjectBudgetByProjectId } = await import(
      "../../lib/project-budget-delete"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "budget-delete-a", name: "Budget Delete A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "budget-delete-b", name: "Budget Delete B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Budget Delete Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Budget Delete Client B" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: {
        tenantId: tenantA.id,
        clientId: clientA.id,
        name: "Budget Delete Project A",
      },
    });
    const projectB = await prismaUnsafe.project.create({
      data: {
        tenantId: tenantB.id,
        clientId: clientB.id,
        name: "Budget Delete Project B",
      },
    });
    const budgetA = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenantA.id, projectId: projectA.id },
    });
    const budgetB = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenantB.id, projectId: projectB.id },
    });
    const lineA = await prismaUnsafe.budgetLineItem.create({
      data: {
        tenantId: tenantA.id,
        budgetId: budgetA.id,
        category: "Production",
        description: "Producer",
      },
    });
    const actualA = await prismaUnsafe.actualizationEntry.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        budgetLineItemId: lineA.id,
        department: "Production",
        label: "Producer",
        estimateCents: 100_000,
        actualCents: 95_000,
        varianceCents: -5_000,
      },
    });

    const asA = (projectId: string) =>
      withTenant({ tenantId: tenantA.id }, () =>
        deleteProjectBudgetByProjectId(projectId),
      );

    assert.equal(await asA(projectB.id), false);
    assert.ok(await prismaUnsafe.projectBudget.findUnique({ where: { id: budgetB.id } }));
    assert.equal(await asA(projectA.id), true);
    assert.equal(await prismaUnsafe.projectBudget.findUnique({ where: { id: budgetA.id } }), null);
    assert.equal(await prismaUnsafe.budgetLineItem.findUnique({ where: { id: lineA.id } }), null);
    assert.deepEqual(
      await prismaUnsafe.actualizationEntry.findUnique({
        where: { id: actualA.id },
        select: { budgetLineItemId: true },
      }),
      { budgetLineItemId: null },
    );
    assert.equal(await asA(projectA.id), false);
  } finally {
    await db.stop();
  }
});
