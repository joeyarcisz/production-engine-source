/**
 * Deterministic, tenant-scoped in-house gear suggestions: owned GearItems
 * that fit the job plus the gear this workspace uses most. No LLM call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("projectEquipmentSuggestions ranks fit and frequency within the tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the equipment-suggestions proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { projectEquipmentSuggestions } = await import("../../lib/project-equipment-suggestions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "gear-sugg", name: "Gear Suggestions" } });
    const otherTenant = await prismaUnsafe.tenant.create({ data: { slug: "gear-sugg-2", name: "Other" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const otherClient = await prismaUnsafe.client.create({ data: { tenantId: otherTenant.id, name: "Client 2" } });

    const gear = (tenantId: string, name: string, active = true) =>
      prismaUnsafe.gearItem.create({ data: { tenantId, name, dailyRateCents: 10000, active } });
    const alexaMini = await gear(tenant.id, "Alexa Mini");
    const aputure = await gear(tenant.id, "Aputure 600d");
    const mkh416 = await gear(tenant.id, "Sennheiser MKH 416");
    await gear(tenant.id, "Old tripod", false);
    await gear(otherTenant.id, "Alexa 35");

    const project = (tenantId: string, clientId: string, name: string, projectType: string | null, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId, clientId, name, projectType, deletedAt } });

    const p = await project(tenant.id, client.id, "P", "commercial");
    const other1 = await project(tenant.id, client.id, "Other 1", "commercial");
    const other2 = await project(tenant.id, client.id, "Other 2", "commercial");
    const gone = await project(tenant.id, client.id, "Gone", "commercial", new Date());

    await prismaUnsafe.projectEquipment.create({
      data: { tenantId: tenant.id, projectId: p.id, gearItemId: mkh416.id, name: mkh416.name, dailyRateCents: 10000 },
    });
    await prismaUnsafe.projectEquipment.create({
      data: { tenantId: tenant.id, projectId: other1.id, gearItemId: aputure.id, name: aputure.name, dailyRateCents: 10000 },
    });
    await prismaUnsafe.projectEquipment.create({
      data: { tenantId: tenant.id, projectId: other2.id, gearItemId: aputure.id, name: aputure.name, dailyRateCents: 10000 },
    });
    await prismaUnsafe.projectEquipment.create({
      data: { tenantId: tenant.id, projectId: gone.id, gearItemId: alexaMini.id, name: alexaMini.name, dailyRateCents: 10000 },
    });

    const result = await withTenant({ tenantId: tenant.id }, () => projectEquipmentSuggestions(p.id));
    const byName = new Map(result.items.map((item) => [item.name, item]));

    assert.ok(!byName.has("Sennheiser MKH 416"), "already on the project");
    assert.ok(!byName.has("Old tripod"), "inactive gear excluded");
    assert.ok(!byName.has("Alexa 35"), "other tenant's gear excluded");

    const alexa = byName.get("Alexa Mini");
    assert.ok(alexa, "Alexa Mini suggested to fit the camera need");
    assert.match(alexa!.reason, /^Fits /);
    assert.equal(alexa!.projectCount, 0);

    const apt = byName.get("Aputure 600d");
    assert.ok(apt, "Aputure suggested from frequency");
    assert.equal(apt!.projectCount, 2);

    assert.equal(otherClient.tenantId, otherTenant.id);
  } finally {
    await db.stop();
  }
});
