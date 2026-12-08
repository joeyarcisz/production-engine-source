/**
 * Bulk import against a real database. Proves the three claims that make this
 * feature safe to hand a paying tenant:
 *
 *  1. Idempotent. The same file imported twice produces no duplicate rows.
 *  2. Partial failure does not corrupt. A malformed row in the middle of a
 *     file neither drops the good rows nor half-commits.
 *  3. Cross-tenant isolation. Tenant A's import is invisible to tenant B,
 *     including when both tenants import a vendor of the SAME name, and the
 *     auto-created vendor categories are walled off too.
 *
 * A bulk loop is the highest-risk place in the product for a tenancy mistake,
 * so the isolation assertions are counts from B's scope, not just A's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const VENDOR_CSV = [
  "Company,Service Type,Email,Phone,Notes",
  "Cine Rental Co,Equipment Rental,dana@example.test,555-0100,net 30",
  "Bright Grip,Grip and Electric,rentals@example.test,555-0101,",
  "Coast Post,Post Production,post@example.test,,",
].join("\n");

const LOCATION_CSV = [
  "Name,Address,City,State,Day Rate,Contact Email",
  "Warehouse A,100 Main St,Dallas,TX,1250,ops@example.test",
  "Loft B,22 Elm Ave,Austin,TX,2400.50,loft@example.test",
].join("\n");

test("bulk import isolation and idempotency", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { parseVendorCsv, parseLocationCsv, parseClientCsv, parseGearCsv } = await import(
      "../../lib/bulk-import-file"
    );
    const { applyVendorImport, applyLocationImport, applyClientImport, applyGearImport } = await import(
      "../../lib/bulk-import-apply"
    );

    const a = await prismaUnsafe.tenant.create({
      data: { slug: "imp-a", name: "Tenant A" },
    });
    const b = await prismaUnsafe.tenant.create({
      data: { slug: "imp-b", name: "Tenant B" },
    });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    await t.test("first import lands every row in the importing tenant", async () => {
      const summary = await asA(() =>
        applyVendorImport(parseVendorCsv(VENDOR_CSV).rows),
      );
      assert.equal(summary.created, 3);
      assert.equal(summary.updated, 0);
      assert.equal(summary.failed, 0);
      assert.equal(await asA(() => prisma.vendor.count()), 3);

      // Categories were auto-created from the file's Service Type column and
      // the vendors point at them.
      assert.equal(await asA(() => prisma.vendorCategory.count()), 3);
      const cine = await asA(() =>
        prisma.vendor.findFirst({
          where: { name: "Cine Rental Co" },
          select: { categoryId: true, tenantId: true, importKey: true },
        }),
      );
      assert.equal(cine?.tenantId, a.id);
      assert.equal(cine?.importKey, "name:cine rental co");
      assert.notEqual(cine?.categoryId, null);
      const category = await asA(() =>
        prisma.vendorCategory.findFirst({ where: { id: cine!.categoryId! } }),
      );
      // The FK points at THIS tenant's category, never a foreign one.
      assert.equal(category?.tenantId, a.id);
    });

    await t.test("re-importing the same file updates in place, no duplicates", async () => {
      const summary = await asA(() =>
        applyVendorImport(parseVendorCsv(VENDOR_CSV).rows),
      );
      assert.equal(summary.created, 0);
      assert.equal(summary.updated, 3);
      assert.equal(await asA(() => prisma.vendor.count()), 3);
      // The auto-created categories are reused, not re-created.
      assert.equal(await asA(() => prisma.vendorCategory.count()), 3);
    });

    await t.test("an edited re-import updates the changed row only", async () => {
      const edited = VENDOR_CSV.replace("net 30", "net 45");
      const summary = await asA(() => applyVendorImport(parseVendorCsv(edited).rows));
      assert.equal(summary.created, 0);
      assert.equal(summary.updated, 3);
      const cine = await asA(() =>
        prisma.vendor.findFirst({ where: { name: "Cine Rental Co" }, select: { notes: true } }),
      );
      assert.equal(cine?.notes, "net 45");
      assert.equal(await asA(() => prisma.vendor.count()), 3);
    });

    await t.test("a malformed row does not drop or half-commit the rest", async () => {
      const dirty = [
        "Name,City,State,Day Rate",
        "Good One,Dallas,TX,100",
        "Bad Rate,Austin,TX,about a grand",
        ",Houston,TX,300",
        "Good Two,Denver,CO,200",
        "Good One,Dallas,TX,999",
      ].join("\n");
      const summary = await asA(() =>
        applyLocationImport(parseLocationCsv(dirty).rows),
      );

      assert.equal(summary.created, 2);
      assert.equal(summary.invalid, 2); // bad rate + missing name
      assert.equal(summary.duplicate, 1); // repeated "Good One"
      assert.equal(summary.failed, 0);

      // The good rows committed, fully.
      const good = await asA(() =>
        prisma.location.findMany({
          where: { importKey: { not: null } },
          select: { name: true, city: true, dayRateCents: true },
          orderBy: { name: "asc" },
        }),
      );
      assert.deepEqual(good, [
        { name: "Good One", city: "Dallas", dayRateCents: 10000 },
        { name: "Good Two", city: "Denver", dayRateCents: 20000 },
      ]);
      // The in-file duplicate kept the FIRST occurrence, not the last.
      assert.equal(good[0].dayRateCents, 10000);

      // The rejected rows left nothing behind.
      assert.equal(await asA(() => prisma.location.count({ where: { name: "Bad Rate" } })), 0);
      assert.equal(await asA(() => prisma.location.count()), 2);

      // Every report line names the producer's spreadsheet line.
      assert.deepEqual(
        summary.outcomes.filter((o) => o.status !== "created").map((o) => o.line),
        [3, 4, 6],
      );
    });

    await t.test("tenant A's import is invisible to tenant B", async () => {
      assert.equal(await asB(() => prisma.vendor.count()), 0);
      assert.equal(await asB(() => prisma.vendorCategory.count()), 0);
      assert.equal(await asB(() => prisma.location.count()), 0);

      const aVendor = await asA(() =>
        prisma.vendor.findFirst({ where: { name: "Cine Rental Co" }, select: { id: true } }),
      );
      // Even by exact id, B reads nothing.
      assert.equal(
        await asB(() => prisma.vendor.findFirst({ where: { id: aVendor!.id } })),
        null,
      );
    });

    await t.test("both tenants may import the same vendor name independently", async () => {
      const summary = await asB(() =>
        applyVendorImport(parseVendorCsv(VENDOR_CSV).rows),
      );
      // The tenant-qualified unique key means A's rows do not block B's.
      assert.equal(summary.created, 3);
      assert.equal(summary.failed, 0);

      assert.equal(await asB(() => prisma.vendor.count()), 3);
      // A still has exactly its own three: B's import added nothing to A.
      assert.equal(await asA(() => prisma.vendor.count()), 3);

      // The same name now exists once per tenant, each stamped correctly.
      const rows = await prismaUnsafe.vendor.findMany({
        where: { name: "Cine Rental Co" },
        select: { tenantId: true },
      });
      assert.equal(rows.length, 2);
      assert.deepEqual(new Set(rows.map((r) => r.tenantId)), new Set([a.id, b.id]));
    });

    await t.test("B's locations import does not touch A's locations", async () => {
      await asB(() => applyLocationImport(parseLocationCsv(LOCATION_CSV).rows));
      assert.equal(await asB(() => prisma.location.count()), 2);
      // A's two locations from the malformed-file test are untouched.
      assert.equal(await asA(() => prisma.location.count()), 2);
      assert.equal(
        await asA(() => prisma.location.count({ where: { name: "Warehouse A" } })),
        0,
      );
      // Money survived the round trip as integer cents.
      const loft = await asB(() =>
        prisma.location.findFirst({ where: { name: "Loft B" }, select: { dayRateCents: true } }),
      );
      assert.equal(loft?.dayRateCents, 240050);
    });

    await t.test("clients match by name, keep typed notes, and stay in their tenant", async () => {
      await asA(() =>
        prisma.client.createMany({
          data: [
            { tenantId: a.id, name: "ACME Films", notes: "Typed by hand" },
            { tenantId: a.id, name: "Unassigned", isDefault: true },
          ],
        }),
      );
      const csv =
        "Client,Notes\nAcme Films,From the file\nNorth Shore Tourism,Net 30\nUnassigned,\nnorth shore tourism,repeat\n";
      const first = await asA(() => applyClientImport(parseClientCsv(csv).rows));
      assert.equal(first.created, 1);
      assert.equal(first.updated, 1);
      assert.equal(first.invalid, 1, "the reserved client is refused");
      assert.equal(first.duplicate, 1);

      const acme = await asA(() =>
        prisma.client.findMany({
          where: { name: { equals: "acme films", mode: "insensitive" } },
          select: { name: true, notes: true },
        }),
      );
      assert.deepEqual(acme, [{ name: "ACME Films", notes: "Typed by hand" }]);

      const again = await asA(() => applyClientImport(parseClientCsv(csv).rows));
      assert.equal(again.created, 0);
      assert.equal(await asA(() => prisma.client.count()), 3);
      assert.equal(await asB(() => prisma.client.count()), 0);
    });

    await t.test("gear matches by SKU then name, and blank cells never wipe", async () => {
      await asA(() =>
        prisma.gearItem.create({
          data: { tenantId: a.id, name: "Sony FX6", dailyRateCents: 40000, active: false },
        }),
      );
      const csv =
        "Item,SKU,Qty,Day Rate\nsony fx6,,2,\nAputure 600d,AP-600,1,85\n";
      const first = await asA(() => applyGearImport(parseGearCsv(csv).rows));
      assert.equal(first.created, 1);
      assert.equal(first.updated, 1);

      const fx6 = await asA(() =>
        prisma.gearItem.findFirst({
          where: { name: "Sony FX6" },
          select: { quantity: true, dailyRateCents: true, active: true },
        }),
      );
      assert.deepEqual(fx6, { quantity: 2, dailyRateCents: 40000, active: false });

      // Renamed in the sheet, same SKU: still the same row.
      const renamed = "Item,SKU,Day Rate\nAputure LS 600d Pro,AP-600,95.50\n";
      const second = await asA(() => applyGearImport(parseGearCsv(renamed).rows));
      assert.equal(second.updated, 1);
      assert.equal(await asA(() => prisma.gearItem.count()), 2);
      const light = await asA(() =>
        prisma.gearItem.findFirst({ where: { sku: "AP-600" }, select: { dailyRateCents: true } }),
      );
      assert.equal(light?.dailyRateCents, 9550);
      assert.equal(await asB(() => prisma.gearItem.count()), 0);
    });

    await t.test("a read-only tenant cannot import", async () => {
      const outcome = await withTenant({ tenantId: b.id, writable: false }, () =>
        applyVendorImport(parseVendorCsv("Name\nBlocked Vendor\n").rows),
      );
      assert.equal(outcome.created, 0);
      assert.equal(outcome.failed, 1);
      assert.equal(
        await asB(() => prisma.vendor.count({ where: { name: "Blocked Vendor" } })),
        0,
      );
    });

    await t.test("importing with no tenant context fails closed", async () => {
      await assert.rejects(() =>
        applyVendorImport(parseVendorCsv("Name\nNo Scope\n").rows),
      );
    });
  } finally {
    await db.stop();
  }
});
