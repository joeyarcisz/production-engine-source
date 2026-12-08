/**
 * Deterministic, tenant-scoped location suggestions: locations this
 * workspace uses most, plus locations whose city, state or region matches
 * the project's shoot location. No LLM call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("projectLocationSuggestions ranks frequency and market match within the tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the location-suggestions proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { projectLocationSuggestions } = await import("../../lib/project-location-suggestions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "loc-sugg", name: "Location Suggestions" } });
    const otherTenant = await prismaUnsafe.tenant.create({ data: { slug: "loc-sugg-2", name: "Other" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const otherClient = await prismaUnsafe.client.create({ data: { tenantId: otherTenant.id, name: "Client 2" } });

    const location = (tenantId: string, name: string, city: string | null, extra: Record<string, unknown> = {}) =>
      prismaUnsafe.location.create({ data: { tenantId, name, city, dayRateCents: 50000, ...extra } });

    const locA = await location(tenant.id, "A", "Dallas");
    const locB = await location(tenant.id, "B", "Houston");
    const locC = await location(tenant.id, "C", "Austin");
    const locD = await location(tenant.id, "D", "Austin");
    await location(otherTenant.id, "E", "Austin");
    await location(tenant.id, "F", "Austin", { origin: "TENANT" });
    await location(tenant.id, "H", "Austin", { isEnabled: false });

    const project = (tenantId: string, clientId: string, name: string, shootLocation: string | null, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId, clientId, name, shootLocation, deletedAt } });

    const p = await project(tenant.id, client.id, "P", "Austin, TX");
    const o1 = await project(tenant.id, client.id, "O1", null);
    const o2 = await project(tenant.id, client.id, "O2", null);
    const o3 = await project(tenant.id, client.id, "O3", null);
    const gone = await project(tenant.id, client.id, "Gone", null, new Date());

    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: o1.id, locationId: locA.id } });
    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: o2.id, locationId: locA.id } });
    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: o3.id, locationId: locA.id } });
    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: o1.id, locationId: locB.id } });
    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: p.id, locationId: locC.id } });
    await prismaUnsafe.projectLocation.create({ data: { tenantId: tenant.id, projectId: gone.id, locationId: locD.id } });

    const result = await withTenant({ tenantId: tenant.id }, () => projectLocationSuggestions(p.id));
    const byName = new Map(result.items.map((item) => [item.name, item]));

    assert.equal(result.items[0]?.name, "A", "highest frequency location first");
    assert.equal(result.items[0]?.projectCount, 3);
    assert.equal(result.items[1]?.name, "B", "second frequency location second");
    assert.equal(result.items[1]?.projectCount, 1);

    const d = byName.get("D");
    assert.ok(d, "D matches shoot location and is enabled");
    assert.match(d!.reason, /^In /);
    assert.equal(d!.projectCount, 0, "the deleted project's link is not counted");

    const f = byName.get("F");
    assert.ok(f, "F is an in-directory Austin match");
    assert.equal(f!.reason, "In Austin");

    assert.ok(!byName.has("C"), "already linked to the project");
    assert.ok(!byName.has("E"), "other tenant's location excluded");
    assert.ok(!byName.has("H"), "disabled location excluded");

    assert.equal(otherClient.tenantId, otherTenant.id);
  } finally {
    await db.stop();
  }
});
