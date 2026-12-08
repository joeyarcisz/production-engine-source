/**
 * Real multi-connection treatment-version acceptance, separately authorized
 * after the PGlite gate. The parent supplies/migrates a loopback test database.
 * Never substitute PGlite or inherit TEST_DATABASE_URL for this proof.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CANONICAL_SLOTS, emptyContentFor } from "../../lib/treatment-slides";
import { withTenant } from "../../lib/tenant-context";

function localConcurrentDatabaseUrl() {
  const value = process.env.TEST_CONCURRENCY_DATABASE_URL;
  if (!value) return null;
  const parsed = new URL(value);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol), "concurrency proof requires PostgreSQL");
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "this synthetic test is authorized only for loopback PostgreSQL");
  assert.notEqual(parsed.searchParams.get("connection_limit"), "1", "one connection cannot prove a race");
  return value;
}

test("parallel treatment requests preserve one retry identity and allocate complete distinct versions", { timeout: 120_000 }, async (t) => {
  const databaseUrl = localConcurrentDatabaseUrl();
  if (!databaseUrl) {
    if (process.env.CI) throw new Error("Treatment concurrency acceptance requires TEST_CONCURRENCY_DATABASE_URL on loopback PostgreSQL. A skipped race is not proof.");
    t.skip("set TEST_CONCURRENCY_DATABASE_URL to the migrated loopback fixture; PGlite is not concurrency proof");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = databaseUrl;
  process.env.POSTGRES_URL_NON_POOLING = databaseUrl;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { deleteTenant } = await import("../../scripts/delete-tenant");
  const tenant = await prismaUnsafe.tenant.create({ data: { slug: `treatment-race-${randomUUID()}`, name: "Fictional Treatment Race" } });
  const scoped = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

  try {
    const { createTreatmentVersion, treatmentFingerprint } = await import("../../lib/treatment-versions");
    const client = await scoped(() => prisma.client.create({ data: { tenantId: tenant.id, name: "Fictional Race Client" } }));

    async function seed(label: string) {
      const project = await scoped(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: `Fictional ${label}` } }));
      const base = await scoped(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: project.id, version: 1, title: "Authored race fixture", createdBy: "Fictional Author", status: "SUBMITTED", content: "Retain this original document.", viewToken: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""), viewTokenExpiresAt: new Date("2030-09-09T12:00:00.000Z") } }));
      await scoped(() => prisma.treatmentSlide.createMany({ data: CANONICAL_SLOTS.map((slot) => ({ tenantId: tenant.id, treatmentId: base.id, slotKey: slot.slotKey, layoutType: slot.layoutType, sortOrder: slot.sortOrder, enabled: true, heading: `Authored ${slot.label}`, content: emptyContentFor(slot.layoutType), backgroundImageUrl: `https://legacy-assets.example.invalid/race/${slot.slotKey}.png` })) }));
      await scoped(() => prisma.treatmentFile.create({ data: { tenantId: tenant.id, treatmentId: base.id, fileName: "Race original.pdf", fileUrl: "https://legacy-assets.example.invalid/race-original.pdf", fileType: "application/pdf", fileSize: 9876 } }));
      return { project, base: await scoped(() => prisma.treatment.findFirstOrThrow({ where: { id: base.id }, include: { slides: { orderBy: { sortOrder: "asc" } }, files: true } })) };
    }

    await t.test("the fixture really permits simultaneous database connections", async () => {
      const workers = await Promise.all(Array.from({ length: 2 }, () => prismaUnsafe.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.08)`));
      assert.equal(new Set(workers.map((rows) => rows[0].pid)).size, 2, "a single-session execution would falsely certify a missing lock");
    });

    await t.test("simultaneous retries create exactly one complete saved version", async () => {
      const { project, base } = await seed("same request");
      const input = { projectId: project.id, createdBy: "Fictional Producer", requestId: randomUUID(), baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) };
      const results = await Promise.all(Array.from({ length: 4 }, () => scoped(() => createTreatmentVersion(input))));
      assert.equal(new Set(results.map((row) => row.id)).size, 1);
      assert.deepEqual(results.map((row) => row.version), [2, 2, 2, 2]);
      const rows = await scoped(() => prisma.treatment.findMany({ where: { projectId: project.id }, orderBy: { version: "asc" }, include: { slides: { orderBy: { sortOrder: "asc" } }, files: true } }));
      assert.equal(rows.length, 2);
      assert.deepEqual(rows[0], base, "retry contention must not touch the submitted base");
      assert.equal(rows[1].slides.length, 11);
      assert.equal(rows[1].files.length, 1);
      assert.equal(rows[1].status, "DRAFT");
      assert.equal(rows[1].viewToken, null);
      assert.equal((rows[1].agentContext as { requestId: string }).requestId, input.requestId);
    });

    await t.test("two different simultaneous requests create sequential complete versions without superseding the parent", async () => {
      const { project, base } = await seed("different requests");
      const requestIds: string[] = [randomUUID(), randomUUID()];
      const results = await Promise.all(requestIds.map((requestId) => scoped(() => createTreatmentVersion({ projectId: project.id, createdBy: "Fictional Producer", requestId, baseTreatmentId: base.id, baseFingerprint: treatmentFingerprint(base) }))));
      assert.equal(new Set(results.map((row) => row.id)).size, 2);
      assert.deepEqual(results.map((row) => row.version).sort((a, b) => a - b), [2, 3]);
      const rows = await scoped(() => prisma.treatment.findMany({ where: { projectId: project.id }, orderBy: { version: "asc" }, include: { slides: { orderBy: { sortOrder: "asc" } }, files: true } }));
      assert.equal(rows.length, 3);
      assert.deepEqual(rows[0], base);
      for (const row of rows.slice(1)) {
        assert.equal(row.slides.length, 11);
        assert.equal(new Set(row.slides.map((slide) => slide.slotKey)).size, 11);
        assert.equal(row.files.length, 1);
        assert.equal(row.content, base.content);
        assert.equal(row.viewToken, null);
        assert.equal(row.status, "DRAFT");
        assert.ok(requestIds.includes((row.agentContext as { requestId: string }).requestId));
      }
    });
    assert.equal(await scoped(() => prisma.portalNotification.count()), 0);
  } finally {
    // Remove only this test's synthetic workspace through canonical cleanup.
    try {
      await deleteTenant(tenant.id);
    } finally {
      await prismaUnsafe.$disconnect();
    }
  }
});
