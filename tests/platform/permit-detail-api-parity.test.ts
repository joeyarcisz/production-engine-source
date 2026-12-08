import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("permit detail carries the donor fields and read contract", () => {
  const schema = read("prisma/schema.prisma");
  const route = read("app/api/pre-pro/permits/[id]/route.ts");
  const helper = read("lib/pre-pro-permit-detail.ts");
  const requirementCollection = read("app/api/pre-pro/permit-requirements/route.ts");
  const requirementDetail = read("app/api/pre-pro/permit-requirements/[id]/route.ts");
  const migration = read(
    "prisma/migrations/20260916000000_permit_detail_parity/migration.sql",
  );

  assert.match(schema, /locationId\s+String\?/);
  assert.match(schema, /location\s+Location\?\s+@relation/);
  assert.match(schema, /permitNumber\s+String\?/);
  assert.match(schema, /currency\s+String\s+@default\("USD"\)/);
  assert.match(schema, /completedAt\s+DateTime\?/);
  assert.match(schema, /sortOrder\s+Int\s+@default\(0\)/);
  assert.match(route, /getPreProPermitDetail\(id\)/);
  assert.match(route, /\{ error: "Not found" \}, \{ status: 404 \}/);
  assert.match(route, /export const GET = withTenantRoute\(GETInner\)/);
  assert.match(helper, /location: \{ select: \{ id: true, name: true \} \}/);
  assert.match(helper, /requirements: \{ orderBy: \{ sortOrder: "asc" \} \}/);
  assert.match(helper, /_count: \{ select: \{ requirements: true \} \}/);
  assert.match(requirementCollection, /orderBy:\[\{sortOrder:"asc"\},\{createdAt:"asc"\}\]/);
  assert.match(requirementCollection, /sortOrder:Number\.isSafeInteger\(b\.sortOrder\)/);
  assert.match(requirementDetail, /completedAt:b\.completed\?\(old\.completedAt\?\?new Date\(\)\):null/);
  assert.match(migration, /ADD COLUMN "locationId" TEXT/);
  assert.match(migration, /ADD COLUMN "permitNumber" TEXT/);
  assert.match(migration, /ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD'/);
  assert.match(migration, /ADD COLUMN "completedAt" TIMESTAMP\(3\)/);
  assert.match(migration, /ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0/);
});

test("permit detail is tenant isolated and requirements use donor ordering", async (t) => {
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
    const { getPreProPermitDetail } = await import(
      "../../lib/pre-pro-permit-detail"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "permit-detail-a", name: "Permit Detail A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "permit-detail-b", name: "Permit Detail B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Permit Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Permit Client B" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Permit Project A" },
    });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Permit Project B" },
    });
    const locationA = await prismaUnsafe.location.create({
      data: { tenantId: tenantA.id, name: "Courthouse" },
    });
    const permitA = await prismaUnsafe.permit.create({
      data: {
        tenantId: tenantA.id,
        projectId: projectA.id,
        locationId: locationA.id,
        kind: "film_permit",
        jurisdiction: "Austin",
        name: "Downtown filming",
        permitNumber: "FP-42",
        currency: "USD",
      },
    });
    const permitB = await prismaUnsafe.permit.create({
      data: {
        tenantId: tenantB.id,
        projectId: projectB.id,
        kind: "other",
        jurisdiction: "Dallas",
        name: "Foreign permit",
      },
    });
    await prismaUnsafe.permitRequirement.createMany({
      data: [
        { tenantId: tenantA.id, permitId: permitA.id, label: "Second", sortOrder: 20 },
        { tenantId: tenantA.id, permitId: permitA.id, label: "First", sortOrder: 10 },
      ],
    });

    const asA = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, work);
    const detail = await asA(() => getPreProPermitDetail(permitA.id));
    assert.equal(detail?.location?.name, "Courthouse");
    assert.equal(detail?.permitNumber, "FP-42");
    assert.equal(detail?.currency, "USD");
    assert.deepEqual(detail?.requirements.map((row) => row.label), ["First", "Second"]);
    assert.equal(detail?._count.requirements, 2);
    assert.equal(await asA(() => getPreProPermitDetail(permitB.id)), null);
    assert.equal(await asA(() => getPreProPermitDetail("missing-permit")), null);
  } finally {
    await db.stop();
  }
});
