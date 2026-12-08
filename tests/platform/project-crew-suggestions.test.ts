/**
 * Deterministic, tenant-scoped crew suggestions for a project: the crew this
 * workspace books most often (excluding the project's own roster), and the
 * positions the roster still lacks for its project type. No LLM call.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { missingPositions, CREW_POSITIONS_BY_PROJECT_TYPE } from "../../lib/project-crew-suggestions";

test("missingPositions is pure and alias-aware", () => {
  const withDp = missingPositions("commercial", [{ role: "DP" }]);
  assert.ok(!withDp.includes("Director of Photography"), "DP alias fills Director of Photography");
  assert.ok(withDp.includes("Gaffer"), "Gaffer still missing");

  assert.deepEqual(missingPositions("commercial", []), CREW_POSITIONS_BY_PROJECT_TYPE.commercial);
  assert.deepEqual(missingPositions("nonsense", []), CREW_POSITIONS_BY_PROJECT_TYPE.other);
});

test("projectCrewSuggestions ranks frequency and fit within the tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the crew-suggestions proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { projectCrewSuggestions } = await import("../../lib/project-crew-suggestions");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "crew-sugg", name: "Crew Suggestions" } });
    const otherTenant = await prismaUnsafe.tenant.create({ data: { slug: "crew-sugg-2", name: "Other" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });

    const crewMember = (tenantId: string, name: string, role: string) =>
      prismaUnsafe.crewMember.create({ data: { tenantId, name, role, dayRateCents: 50000 } });
    const a = await crewMember(tenant.id, "A", "Gaffer");
    const b = await crewMember(tenant.id, "B", "Sound Mixer");
    const c = await crewMember(tenant.id, "C", "Producer");
    const d = await crewMember(tenant.id, "D", "Key Grip");
    const e = await crewMember(otherTenant.id, "E", "Gaffer");

    const project = (tenantId: string, clientId: string, name: string, projectType: string | null, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId, clientId, name, projectType, deletedAt } });

    const p = await project(tenant.id, client.id, "P", "commercial");
    const o1 = await project(tenant.id, client.id, "O1", "commercial");
    const o2 = await project(tenant.id, client.id, "O2", "commercial");
    const o3 = await project(tenant.id, client.id, "O3", "commercial");
    const g = await project(tenant.id, client.id, "G", "commercial", new Date());
    const otherClient = await prismaUnsafe.client.create({ data: { tenantId: otherTenant.id, name: "Client 2" } });
    const q = await project(otherTenant.id, otherClient.id, "Q", "commercial");

    const projectCrew = (tenantId: string, projectId: string, crewMemberId: string, name: string, role: string) =>
      prismaUnsafe.projectCrew.create({ data: { tenantId, projectId, crewMemberId, name, role } });

    await projectCrew(tenant.id, o1.id, a.id, "A", "Gaffer");
    await projectCrew(tenant.id, o2.id, a.id, "A", "Gaffer");
    await projectCrew(tenant.id, o3.id, a.id, "A", "Gaffer");
    await projectCrew(tenant.id, o1.id, b.id, "B", "Sound Mixer");
    await projectCrew(tenant.id, p.id, c.id, "C", "Producer");
    await projectCrew(tenant.id, g.id, d.id, "D", "Key Grip");
    await projectCrew(otherTenant.id, q.id, e.id, "E", "Gaffer");

    const result = await withTenant({ tenantId: tenant.id }, () => projectCrewSuggestions(p.id));
    const namesInOrder = result.frequent.map((row) => row.name);
    assert.deepEqual(namesInOrder, ["A", "B"]);
    assert.deepEqual(result.frequent.map((row) => row.projectCount), [3, 1]);

    const rowA = result.frequent.find((row) => row.name === "A");
    assert.equal(rowA?.fillsPosition, "Gaffer");

    assert.ok(!result.positions.includes("Producer"), "Producer already filled by C");
    assert.ok(result.positions.includes("Director"), "Director still missing");

    assert.ok(!namesInOrder.includes("C"), "already on the roster");
    assert.ok(!namesInOrder.includes("D"), "only on a deleted project");
    assert.ok(!namesInOrder.includes("E"), "belongs to another tenant");
  } finally {
    await db.stop();
  }
});
