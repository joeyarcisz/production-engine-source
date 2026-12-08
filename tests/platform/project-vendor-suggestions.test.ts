/**
 * Deterministic, tenant-scoped vendor suggestions: vendors this workspace
 * uses most, plus preferred vendors and vendors from the tenant's own
 * directory. No LLM call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("projectVendorSuggestions ranks frequency, preferred and directory vendors within the tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the vendor-suggestions proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { projectVendorSuggestions } = await import("../../lib/project-vendor-suggestions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "vendor-sugg", name: "Vendor Suggestions" } });
    const otherTenant = await prismaUnsafe.tenant.create({ data: { slug: "vendor-sugg-2", name: "Other" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const otherClient = await prismaUnsafe.client.create({ data: { tenantId: otherTenant.id, name: "Client 2" } });

    const vendor = (tenantId: string, name: string, extra: Record<string, unknown> = {}) =>
      prismaUnsafe.vendor.create({ data: { tenantId, name, ...extra } });

    const vendorA = await vendor(tenant.id, "A");
    const vendorB = await vendor(tenant.id, "B");
    const vendorC = await vendor(tenant.id, "C");
    const vendorD = await vendor(tenant.id, "D", { preferred: true });
    await vendor(otherTenant.id, "E");
    await vendor(tenant.id, "F", { origin: "TENANT" });

    const project = (tenantId: string, clientId: string, name: string, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId, clientId, name, deletedAt } });

    const p = await project(tenant.id, client.id, "P");
    const o1 = await project(tenant.id, client.id, "O1");
    const o2 = await project(tenant.id, client.id, "O2");
    const o3 = await project(tenant.id, client.id, "O3");
    const gone = await project(tenant.id, client.id, "Gone", new Date());

    await prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendorA.id, projectId: o1.id } });
    await prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendorA.id, projectId: o2.id } });
    await prismaUnsafe.vendorCommitment.create({
      data: { tenantId: tenant.id, vendorId: vendorA.id, projectId: o3.id, description: "A on O3" },
    });

    await prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendorB.id, projectId: o1.id } });
    await prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendorB.id, projectId: o1.id } });

    await prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendorC.id, projectId: p.id } });

    await prismaUnsafe.vendorCommitment.create({
      data: { tenantId: tenant.id, vendorId: vendorD.id, projectId: gone.id, description: "D on Gone" },
    });

    const result = await withTenant({ tenantId: tenant.id }, () => projectVendorSuggestions(p.id));
    const byName = new Map(result.items.map((item) => [item.name, item]));

    assert.equal(result.items[0]?.name, "A", "highest frequency vendor first");
    assert.equal(result.items[0]?.projectCount, 3);
    assert.equal(result.items[1]?.name, "B", "second frequency vendor second");
    assert.equal(result.items[1]?.projectCount, 1, "two quotes on the same project count once");

    const d = byName.get("D");
    assert.ok(d, "D is preferred and present");
    assert.equal(d!.reason, "Preferred vendor");
    assert.equal(d!.projectCount, 0, "the deleted project's commitment is not counted");

    const f = byName.get("F");
    assert.ok(f, "F is an in-directory vendor");
    assert.equal(f!.reason, "In your directory");

    assert.ok(!byName.has("C"), "already linked to the project");
    assert.ok(!byName.has("E"), "other tenant's vendor excluded");

    assert.equal(otherClient.tenantId, otherTenant.id);
  } finally {
    await db.stop();
  }
});
