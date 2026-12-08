/**
 * Tenant reference-data isolation + preserved shadow utility, against a real DB.
 * Proves the fail-closed tenant runtime guarantees:
 *  - tenants see only their own rows while the donor-derived baseline is disabled;
 *  - tenant additions are private (tenant B never sees tenant A's rows);
 *  - baseline rows always carry a real tenantId (pe_baseline), never NULL;
 *  - dropping the baseline scope fails closed (throws), never leaks.
 * The pure shadow utility remains covered for a future curated PE baseline.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("tenant reference data: shared baseline disabled, preserved, isolated", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe, prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const {
      baselineEnabledFor,
      listVendors,
      resolveHybrid,
      mergeShadowed,
      SHARED_REFERENCE_BASELINE_RUNTIME_STATE,
    } = await import("../../lib/reference-data");
    const { PE_BASELINE_TENANT_ID, PE_BASELINE_SLUG } = await import("../../lib/pe-baseline");

    // The reserved baseline tenant + a real tenant A and B.
    await prismaUnsafe.tenant.create({
      data: { id: PE_BASELINE_TENANT_ID, slug: PE_BASELINE_SLUG, name: "PE Baseline" },
    });
    const a = await prismaUnsafe.tenant.create({ data: { slug: "ref-a", name: "A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "ref-b", name: "B" } });
    const asBaseline = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: PE_BASELINE_TENANT_ID }, fn);
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    // Seed two baseline vendors (owned by pe_baseline), keyed.
    await asBaseline(async () => {
      await prisma.vendor.create({
        data: { tenantId: PE_BASELINE_TENANT_ID, name: "Baseline Camera House", category: "camera", origin: "BASELINE_SEED", baselineKey: "camera-house" },
      });
      await prisma.vendor.create({
        data: { tenantId: PE_BASELINE_TENANT_ID, name: "Baseline Grip Co", category: "grip", origin: "BASELINE_SEED", baselineKey: "grip-co" },
      });
    });

    await t.test("baseline rows carry a real tenantId, never NULL", async () => {
      const nulls = await prismaUnsafe.vendor.count({ where: { tenantId: undefined as never } }).catch(() => 0);
      void nulls;
      const all = await prismaUnsafe.vendor.findMany({ select: { tenantId: true } });
      assert.ok(all.length >= 2);
      assert.ok(all.every((v) => v.tenantId === PE_BASELINE_TENANT_ID));
    });

    await t.test("a tenant sees only its own rows while shared baseline runtime is disabled", async () => {
      // Tenant A adds an override-shaped row and a private vendor. Neither
      // causes the preserved baseline corpus to enter tenant runtime.
      await asA(async () => {
        await prisma.vendor.create({
          data: { tenantId: a.id, name: "A's Camera House", category: "camera", origin: "TENANT", baselineKey: "camera-house" },
        });
        await prisma.vendor.create({
          data: { tenantId: a.id, name: "A Private Editor", category: "post", origin: "TENANT" },
        });
      });

      const names = (await asA(() => listVendors())).map((v) => v.name).sort();
      assert.deepEqual(names, ["A Private Editor", "A's Camera House"]);
      assert.equal(await asA(() => baselineEnabledFor("vendors")), false);
      assert.equal(
        SHARED_REFERENCE_BASELINE_RUNTIME_STATE,
        "disabled_unreviewed_corpus"
      );
    });

    await t.test("tenant additions are private (B never sees A's rows)", async () => {
      const bNames = (await asB(() => listVendors())).map((v) => v.name).sort();
      assert.deepEqual(bNames, []);
    });

    await t.test("an explicit disabled hybrid read stays own-only", async () => {
      const aOwnOnly = await asA(() =>
        resolveHybrid(() => prisma.vendor.findMany({ orderBy: { name: "asc" } }), { baselineEnabled: false })
      );
      assert.deepEqual(
        aOwnOnly.map((v) => v.name).sort(),
        ["A Private Editor", "A's Camera House"]
      );
    });

    await t.test("the preserved merge utility can support a future curated baseline", async () => {
      const names = await asA(async () => {
        const rows = await resolveHybrid(
          () => prisma.vendor.findMany({ orderBy: { name: "asc" } }),
          { baselineEnabled: true }
        );
        return rows.map((row) => row.name).sort();
      });
      assert.deepEqual(names, ["A Private Editor", "A's Camera House", "Baseline Grip Co"]);
    });

    await t.test("dropping the baseline scope fails closed (throws, no leak)", async () => {
      // Calling a scoped read with NO active tenant context must throw, proving
      // the second baseline read cannot silently run unscoped.
      await assert.rejects(() => prisma.vendor.findMany());
    });

    // mergeShadowed is re-exported and pure; a spot check against live rows.
    await t.test("mergeShadowed drops the baseline row that a tenant key shadows", () => {
      const merged = mergeShadowed(
        [{ id: "t", baselineKey: "camera-house" }],
        [
          { id: "b1", baselineKey: "camera-house" },
          { id: "b2", baselineKey: "grip-co" },
        ]
      );
      assert.deepEqual(merged.map((r) => r.id), ["t", "b2"]);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
