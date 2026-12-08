/**
 * scripts/seed-pe-baseline.ts claims to be idempotent and "safe to run on every
 * deploy". It was only half idempotent: the tenant upsert set `status` and
 * `name` on its create branch but updated only `slug`, and the vendor and
 * networkResource upserts set `origin` on create alone. A row that had drifted
 * off the declared state stayed drifted, and the seed printed its usual success
 * line either way. Same shape as the `--billing-status` bug in
 * scripts/provision-user.ts.
 *
 * `origin` is the load-bearing one: BASELINE_SEED is what keeps these rows
 * uneditable and labelled "Shared baseline" in the reference surfaces
 * (app/api/production/locations/[id]/route.ts, app/app/vendors/[id]/page.tsx).
 *
 * Forcing the declared state is safe here, and NOT safe in provision-user.ts,
 * because these are fixed constants for a reserved tenant nobody signs in as
 * rather than a customer workspace whose billing state is real.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("re-seeding pe_baseline converges drifted rows", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { PE_BASELINE_TENANT_ID, PE_BASELINE_SLUG } = await import("../../lib/pe-baseline");
    const { seedPeBaseline } = await import("../../scripts/seed-pe-baseline");

    await t.test("the first run creates the declared baseline state", async () => {
      await seedPeBaseline();

      const tenant = await prismaUnsafe.tenant.findUnique({
        where: { id: PE_BASELINE_TENANT_ID },
      });
      assert.equal(tenant?.slug, PE_BASELINE_SLUG);
      assert.equal(tenant?.name, "PE Baseline");
      assert.equal(tenant?.status, "ACTIVE");

      const vendors = await prismaUnsafe.vendor.findMany({
        where: { tenantId: PE_BASELINE_TENANT_ID },
      });
      const network = await prismaUnsafe.networkResource.findMany({
        where: { tenantId: PE_BASELINE_TENANT_ID },
      });
      assert.equal(vendors.length, 3);
      assert.equal(network.length, 3);
      assert.ok(vendors.every((v) => v.origin === "BASELINE_SEED"));
      assert.ok(network.every((n) => n.origin === "BASELINE_SEED"));
    });

    await t.test("a re-run restores a tenant that drifted off the declared state", async () => {
      await prismaUnsafe.tenant.update({
        where: { id: PE_BASELINE_TENANT_ID },
        data: { status: "CANCELED", name: "Renamed By Hand" },
      });

      await seedPeBaseline();

      const tenant = await prismaUnsafe.tenant.findUnique({
        where: { id: PE_BASELINE_TENANT_ID },
      });
      assert.equal(tenant?.status, "ACTIVE", "status was set on create only");
      assert.equal(tenant?.name, "PE Baseline", "name was set on create only");
    });

    await t.test("a re-run restores origin on a drifted baseline row", async () => {
      // origin is what makes these rows read-only downstream, so losing it
      // silently turns shared baseline data into editable tenant data.
      await prismaUnsafe.vendor.updateMany({
        where: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: "camera-house" },
        data: { origin: "TENANT", name: "Drifted Camera House" },
      });
      await prismaUnsafe.networkResource.updateMany({
        where: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: "dp" },
        data: { origin: "TENANT", dayRateCents: 1 },
      });

      await seedPeBaseline();

      const vendor = await prismaUnsafe.vendor.findFirst({
        where: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: "camera-house" },
      });
      assert.equal(vendor?.origin, "BASELINE_SEED", "origin was set on create only");
      assert.equal(vendor?.name, "Regional Camera House");

      const resource = await prismaUnsafe.networkResource.findFirst({
        where: { tenantId: PE_BASELINE_TENANT_ID, baselineKey: "dp" },
      });
      assert.equal(resource?.origin, "BASELINE_SEED", "origin was set on create only");
      assert.equal(resource?.dayRateCents, 120000);
    });

    await t.test("re-running does not duplicate keyed rows", async () => {
      await seedPeBaseline();
      assert.equal(
        await prismaUnsafe.vendor.count({ where: { tenantId: PE_BASELINE_TENANT_ID } }),
        3
      );
      assert.equal(
        await prismaUnsafe.networkResource.count({ where: { tenantId: PE_BASELINE_TENANT_ID } }),
        3
      );
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});
