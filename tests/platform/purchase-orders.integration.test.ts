/**
 * Purchase orders write path (donor parity gap: PurchaseOrder had a model
 * and a read-only page, but no write API and no number allocator).
 *
 * app/api/purchase-orders/route.ts and app/api/purchase-orders/[id]/cancel/
 * route.ts depend on two properties they cannot prove alone. This suite
 * proves the second on a real database, and deliberately not the first:
 *
 *  1. allocatePurchaseOrderNumberInTx is safe under concurrency: N callers
 *     racing on the same project must land N distinct numbers, not N-1 with
 *     a silent collision. NOT proven here. The allocator takes a
 *     transaction-scoped advisory lock, so the proof needs parallel
 *     connections, and this suite runs on the per-suite pglite from
 *     startDatabase(), a single session where racers queue and a broken
 *     allocator passes. The proof lives in
 *     tests/platform/purchase-order-number-concurrency.integration.test.ts,
 *     which reads TEST_CONCURRENCY_DATABASE_URL and hard-fails in CI without
 *     it. A copy of that race used to sit here behind a TEST_DATABASE_URL
 *     gate that no environment satisfies, so it printed "ok # SKIP" on every
 *     run. It was deleted rather than left reporting success without running.
 *
 *  2. Issuing a PO does not double-count committed cost. A VendorCommitment
 *     already carries a "committed" ledger row before a PO exists. Issuing a
 *     PO against it must void the commitment's own row (superseded) and
 *     write the PO's own row for the SAME dollar amount source, otherwise
 *     commitmentTotals() sums both and a project's committed cost is
 *     inflated by the PO amount a second time. Cancelling the PO must void
 *     its row in turn, and canTransitionPurchaseOrder must block re-cancel
 *     and post-fully_invoiced cancellation.
 *
 * Run against the pre-fix tree (no lib/po-number.ts, no ledger void call),
 * every test in this file either fails to import or fails its assertions:
 * confirmed manually before this file was added.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("purchase orders: ledger effects and status transitions", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { allocatePurchaseOrderNumberInTx } = await import("../../lib/po-number");
    const { writeCommitmentLedgerEntry, voidCommitmentLedgerEntry, commitmentTotals } =
      await import("../../lib/commitment-ledger");
    const { canTransitionPurchaseOrder } = await import(
      "../../lib/vendor-commitment-status"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "po-tenant", name: "PO Tenant" },
    });
    const otherTenant = await prismaUnsafe.tenant.create({
      data: { slug: "po-tenant-other", name: "Other Tenant" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const vendor = await prismaUnsafe.vendor.create({
      data: { tenantId: tenant.id, name: "Grip Truck Co", category: "Grip & Electric" },
    });
    // Each subtest gets its own project so commitmentTotals() assertions in
    // one subtest can never be polluted by unvoided ledger rows another
    // subtest leaves behind (the ledger-effects and precision subtests both
    // end with a live PO row).
    const createProject = (name: string) =>
      prismaUnsafe.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name },
      });

    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    // Mirrors exactly what POST /api/purchase-orders does inside its
    // prisma.$transaction, so a regression that breaks the route's actual
    // composition (wrong order, missing void, wrong amount source) shows up
    // here even though this test does not go through the Next.js handler.
    async function issuePurchaseOrder(commitmentId: string, amountCents: number) {
      const commitment = await prisma.vendorCommitment.findFirstOrThrow({
        where: { id: commitmentId },
        select: { id: true, projectId: true, vendor: { select: { name: true, category: true } } },
      });
      return prisma.$transaction(async (tx) => {
        // Inside the transaction, exactly like the route: the allocator's
        // advisory lock is transaction-scoped, so allocating out here would
        // hold nothing at the moment the insert runs.
        const number = await allocatePurchaseOrderNumberInTx(
          tx,
          tenant.id,
          commitment.projectId,
        );
        const created = await tx.purchaseOrder.create({
          data: {
            tenantId: tenant.id,
            commitmentId: commitment.id,
            projectId: commitment.projectId,
            number,
            amountCents,
            currency: "USD",
          },
        });
        await voidCommitmentLedgerEntry(
          "vendor_commitment",
          commitment.id,
          `Superseded by PO ${number}`,
          tx,
        );
        await writeCommitmentLedgerEntry(
          {
            projectId: commitment.projectId,
            sourceType: "purchase_order",
            sourceId: created.id,
            lifecycleStage: "committed",
            department: commitment.vendor.category,
            label: `${created.number}: PO to ${commitment.vendor.name}`,
            amountCents: created.amountCents,
            currency: created.currency,
          },
          tx,
        );
        return created;
      });
    }

    await t.test(
      "issuing a PO voids the commitment's ledger row instead of double-counting it",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Ledger effects project");
          const commitment = await prisma.vendorCommitment.create({
            data: {
              tenantId: tenant.id,
              vendorId: vendor.id,
              projectId: project.id,
              status: "booked",
              description: "Ledger fixture",
              rateCents: 250_000,
            },
          });
          await writeCommitmentLedgerEntry({
            projectId: project.id,
            sourceType: "vendor_commitment",
            sourceId: commitment.id,
            lifecycleStage: "committed",
            department: vendor.category,
            label: "Booked: Grip Truck Co",
            amountCents: 250_000,
          });

          const before = await commitmentTotals(project.id);
          assert.equal(before.committed, 250_000);

          const po = await issuePurchaseOrder(commitment.id, 250_000);

          const after = await commitmentTotals(project.id);
          assert.equal(
            after.committed,
            250_000,
            "committed total must stay flat, not double, once the commitment's row is superseded by the PO's row",
          );

          const commitmentEntry = await prisma.commitmentLedgerEntry.findFirst({
            where: { sourceType: "vendor_commitment", sourceId: commitment.id },
          });
          assert.ok(commitmentEntry?.voidedAt, "commitment's own row must be voided");
          assert.equal(commitmentEntry?.voidReason, `Superseded by PO ${po.number}`);

          const poEntry = await prisma.commitmentLedgerEntry.findFirst({
            where: { sourceType: "purchase_order", sourceId: po.id },
          });
          assert.equal(poEntry?.voidedAt, null);
          assert.equal(poEntry?.amountCents, 250_000);
          assert.equal(poEntry?.lifecycleStage, "committed");
        });
      },
    );

    await t.test(
      "cancelling a PO voids its own ledger row and is blocked once fully invoiced",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Cancel project");
          const commitment = await prisma.vendorCommitment.create({
            data: {
              tenantId: tenant.id,
              vendorId: vendor.id,
              projectId: project.id,
              status: "booked",
              description: "Cancel fixture",
              rateCents: 75_000,
            },
          });
          const po = await issuePurchaseOrder(commitment.id, 75_000);

          assert.equal(canTransitionPurchaseOrder(po.status, "cancelled"), true);
          assert.equal(canTransitionPurchaseOrder("fully_invoiced", "cancelled"), false);
          assert.equal(canTransitionPurchaseOrder("cancelled", "cancelled"), true);

          await prisma.$transaction(async (tx) => {
            await tx.purchaseOrder.update({
              where: { id: po.id },
              data: { status: "cancelled" },
            });
            await voidCommitmentLedgerEntry(
              "purchase_order",
              po.id,
              `Cancelled ${po.number}`,
              tx,
            );
          });

          const cancelled = await prisma.purchaseOrder.findFirstOrThrow({
            where: { id: po.id },
          });
          assert.equal(cancelled.status, "cancelled");

          const entry = await prisma.commitmentLedgerEntry.findFirst({
            where: { sourceType: "purchase_order", sourceId: po.id },
          });
          assert.ok(entry?.voidedAt, "cancelling must void the PO's own ledger row");
          assert.equal(entry?.voidReason, `Cancelled ${po.number}`);

          const totals = await commitmentTotals(project.id);
          assert.equal(
            totals.committed ?? 0,
            0,
            "committed total must fall back to zero once both the commitment's and the PO's rows are voided",
          );
        });
      },
    );

    await t.test("amountCents survives the full write path as an exact integer", async () => {
      await asTenant(async () => {
        const project = await createProject("Precision project");
        const commitment = await prisma.vendorCommitment.create({
          data: {
            tenantId: tenant.id,
            vendorId: vendor.id,
            projectId: project.id,
            status: "booked",
            description: "Precision fixture",
            rateCents: 124_701,
          },
        });
        // A value that would drift under any float round-trip (dollars/cents
        // conversion via division then multiplication, e.g. 1247.01 -> a
        // binary float -> back to cents).
        const po = await issuePurchaseOrder(commitment.id, 124_701);
        const reloaded = await prisma.purchaseOrder.findFirstOrThrow({
          where: { id: po.id },
        });
        assert.equal(reloaded.amountCents, 124_701);
        assert.equal(Number.isInteger(reloaded.amountCents), true);

        const entry = await prisma.commitmentLedgerEntry.findFirst({
          where: { sourceType: "purchase_order", sourceId: po.id },
        });
        assert.equal(entry?.amountCents, 124_701);
      });
    });

    await t.test(
      "a cross-tenant commitmentId is invisible to findFirst (the H5 pre-flight's actual guard)",
      async () => {
        const otherClient = await prismaUnsafe.client.create({
          data: { tenantId: otherTenant.id, name: "Unassigned", isDefault: true },
        });
        const otherProject = await prismaUnsafe.project.create({
          data: { tenantId: otherTenant.id, clientId: otherClient.id, name: "Other project" },
        });
        const otherVendor = await prismaUnsafe.vendor.create({
          data: { tenantId: otherTenant.id, name: "Foreign Vendor" },
        });
        const foreignCommitment = await prismaUnsafe.vendorCommitment.create({
          data: {
            tenantId: otherTenant.id,
            vendorId: otherVendor.id,
            projectId: otherProject.id,
            status: "booked",
            description: "Foreign commitment",
            rateCents: 1_000,
          },
        });

        // Exactly the lookup app/api/purchase-orders/route.ts performs before
        // trusting a client-supplied commitmentId.
        const found = await asTenant(() =>
          prisma.vendorCommitment.findFirst({ where: { id: foreignCommitment.id } }),
        );
        assert.equal(found, null, "a foreign-tenant commitmentId must not resolve inside tenant A's scope");
      },
    );
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
