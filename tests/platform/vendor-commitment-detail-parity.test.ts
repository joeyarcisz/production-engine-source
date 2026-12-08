import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("vendor commitment detail and status routes expose the donor lifecycle", () => {
  const schema = read("prisma/schema.prisma");
  const detail = read("app/api/vendor-commitments/[id]/route.ts");
  const status = read("app/api/vendor-commitments/[id]/status/route.ts");
  const helper = read("lib/vendor-commitment-detail.ts");
  const migration = read(
    "prisma/migrations/20260914000000_vendor_commitment_status_parity/migration.sql",
  );

  // `proposed` is kept deliberately. GLM Admin does not carry it, so this is a
  // considered divergence from the donor rather than a parity gap: a commitment
  // offered to a vendor but not yet confirmed is a real distinction, and any row
  // already holding the state must not be silently rewritten to `booked`.
  // `completed` -> `fulfilled` is donor parity and stays.
  assert.match(
    schema,
    /enum VendorCommitmentStatus \{\s+proposed\s+booked\s+active\s+fulfilled\s+cancelled\s+\}/,
  );
  assert.doesNotMatch(
    schema,
    /enum VendorCommitmentStatus \{[^}]*\bcompleted\b/,
  );
  assert.match(detail, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(detail, /getVendorCommitmentDetail\(id\)/);
  assert.match(detail, /updateVendorCommitment\(id,/);
  assert.match(detail, /deleteVendorCommitment\(id\)/);
  assert.match(detail, /export const GET = withTenantRoute\(GETInner\)/);
  assert.match(detail, /export const PATCH = withTenantRoute\(PATCHInner\)/);
  assert.match(detail, /export const DELETE = withTenantRoute\(DELETEInner\)/);
  // `booked` is the rung out of `proposed`; see the enum note above.
  assert.match(status, /z\.enum\(\["booked", "active", "fulfilled"\]\)/);
  assert.match(status, /transitionVendorCommitment\(id, body\.status\)/);
  assert.match(helper, /purchaseOrders: \{ orderBy: \{ issuedAt: "desc" \} \}/);
  assert.match(helper, /Cancel associated POs before deleting this commitment/);
  assert.match(migration, /WHEN 'completed' THEN 'fulfilled'/);
  // The reclassification this migration used to carry is gone: an existing
  // `proposed` commitment keeps its state through the rename.
  assert.doesNotMatch(migration, /WHEN 'proposed'/);
  assert.match(migration, /AS ENUM \(\s*'proposed',/);
});

test("vendor commitment lifecycle preserves tenant and PO boundaries", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const {
      deleteVendorCommitment,
      getVendorCommitmentDetail,
      transitionVendorCommitment,
      updateVendorCommitment,
    } = await import("../../lib/vendor-commitment-detail");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "commitment-detail-a", name: "Commitment Detail A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "commitment-detail-b", name: "Commitment Detail B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
    });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Project B" },
    });
    const vendorA = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantA.id, name: "Vendor A", category: "Camera" },
    });
    const vendorB = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantB.id, name: "Vendor B", category: "Grip" },
    });
    const createCommitment = (
      tenantId: string,
      vendorId: string,
      projectId: string,
      description: string,
    ) =>
      prismaUnsafe.vendorCommitment.create({
        data: {
          tenantId,
          vendorId,
          projectId,
          description,
          status: "booked",
          rateCents: 125_000,
        },
      });
    const editable = await createCommitment(
      tenantA.id,
      vendorA.id,
      projectA.id,
      "Camera package",
    );
    const withPo = await createCommitment(
      tenantA.id,
      vendorA.id,
      projectA.id,
      "Grip package",
    );
    const foreign = await createCommitment(
      tenantB.id,
      vendorB.id,
      projectB.id,
      "Foreign package",
    );
    await prismaUnsafe.purchaseOrder.create({
      data: {
        tenantId: tenantA.id,
        commitmentId: withPo.id,
        projectId: projectA.id,
        number: "PO-1",
        amountCents: 125_000,
      },
    });

    const asA = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, work);
    const detail = await asA(() => getVendorCommitmentDetail(editable.id));
    assert.equal(detail?.project.title, "Project A");
    assert.equal(detail?.vendor.name, "Vendor A");
    assert.equal(detail?.fromQuote, null);
    assert.equal(await asA(() => getVendorCommitmentDetail(foreign.id)), null);

    const updated = await asA(() =>
      updateVendorCommitment(editable.id, {
        description: "Camera package revised",
        rateCents: 130_000,
      }),
    );
    assert.equal(updated.outcome, "updated");
    assert.equal(
      await prismaUnsafe.vendorCommitment
        .findUniqueOrThrow({ where: { id: editable.id } })
        .then((row) => row.rateCents),
      130_000,
    );
    assert.deepEqual(
      await asA(() => transitionVendorCommitment(editable.id, "active")),
      { outcome: "updated", status: "active" },
    );
    assert.deepEqual(
      await asA(() => transitionVendorCommitment(editable.id, "fulfilled")),
      { outcome: "updated", status: "fulfilled" },
    );
    assert.equal(
      (await asA(() => updateVendorCommitment(editable.id, { notes: "late" })))
        .outcome,
      "terminal",
    );
    assert.equal(
      (await asA(() => deleteVendorCommitment(withPo.id))).outcome,
      "purchase_orders",
    );
    assert.ok(
      await prismaUnsafe.vendorCommitment.findUnique({
        where: { id: withPo.id },
      }),
    );
    assert.equal(
      (await asA(() => deleteVendorCommitment(foreign.id))).outcome,
      "not_found",
    );
  } finally {
    await db.stop();
  }
});
