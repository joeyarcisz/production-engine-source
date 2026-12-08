/**
 * Deterministic, tenant-scoped cast suggestions for a project: the cast this
 * workspace books most often (excluding the project's own roster), backfilled
 * with the tenant's most recently booked cast members. No LLM call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("projectCastSuggestions ranks frequency and recency within the tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the cast-suggestions proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { projectCastSuggestions } = await import("../../lib/project-cast-suggestions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "cast-sugg", name: "Cast Suggestions" } });
    const otherTenant = await prismaUnsafe.tenant.create({ data: { slug: "cast-sugg-2", name: "Other" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const otherClient = await prismaUnsafe.client.create({ data: { tenantId: otherTenant.id, name: "Client 2" } });

    const castMember = (
      tenantId: string,
      name: string,
      lastBooked: Date | null = null,
      deletedAt: Date | null = null,
    ) => prismaUnsafe.castMember.create({ data: { tenantId, name, lastBooked, deletedAt } });
    const a = await castMember(tenant.id, "A");
    const b = await castMember(tenant.id, "B");
    const c = await castMember(tenant.id, "C");
    const d = await castMember(tenant.id, "D", null, new Date());
    const e = await castMember(otherTenant.id, "E");
    await castMember(tenant.id, "F", new Date("2026-05-01T00:00:00.000Z"));

    const project = (tenantId: string, clientId: string, name: string, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId, clientId, name, deletedAt } });

    const p = await project(tenant.id, client.id, "P");
    const o1 = await project(tenant.id, client.id, "O1");
    const o2 = await project(tenant.id, client.id, "O2");
    const o3 = await project(tenant.id, client.id, "O3");
    const g = await project(tenant.id, client.id, "G", new Date());
    const q = await project(otherTenant.id, otherClient.id, "Q");

    const projectCast = (tenantId: string, projectId: string, castMemberId: string) =>
      prismaUnsafe.projectCast.create({ data: { tenantId, projectId, castMemberId } });

    await projectCast(tenant.id, o1.id, a.id);
    await projectCast(tenant.id, o2.id, a.id);
    await projectCast(tenant.id, o3.id, a.id);
    await projectCast(tenant.id, o1.id, b.id);
    await projectCast(tenant.id, p.id, c.id);
    await projectCast(tenant.id, g.id, d.id);
    await projectCast(otherTenant.id, q.id, e.id);

    const result = await withTenant({ tenantId: tenant.id }, () => projectCastSuggestions(p.id));
    const namesInOrder = result.items.map((row) => row.name);

    assert.equal(namesInOrder[0], "A");
    assert.equal(namesInOrder[1], "B");
    assert.equal(result.items[0].projectCount, 3);
    assert.equal(result.items[1].projectCount, 1);

    const rowF = result.items.find((row) => row.name === "F");
    assert.ok(rowF, "F should be backfilled");
    assert.ok(rowF?.reason.startsWith("Booked"), "F should have a booked reason");

    assert.ok(!namesInOrder.includes("C"), "already on the roster");
    assert.ok(!namesInOrder.includes("D"), "only on a deleted project");
    assert.ok(!namesInOrder.includes("E"), "belongs to another tenant");
  } finally {
    await db.stop();
  }
});
