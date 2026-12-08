/**
 * GET (single) / PATCH / DELETE for one purchase order.
 *
 * The create, list, and cancel half of the PO write path ships separately.
 * This file covers only the detail route and the ledger consequences that are
 * unique to it.
 *
 * Donor semantics preserved (GLM Admin app/api/purchase-orders/[id]/route.ts):
 * edit only while `issued`, refuse to delete a PO that has invoices and point
 * the caller at cancel, and answer 404 rather than 403 for another tenant's
 * row so a foreign caller learns nothing about it.
 *
 * Two things the donor does NOT do, because the donor has no commitment
 * ledger:
 *
 *  1. PATCH re-writes the PO's committed ledger row in the SAME transaction
 *     when the amount changes. The donor edits the amount and leaves the row
 *     written at issue time alone, so committed cost and EFC disagree with the
 *     PO on screen from then on.
 *
 *  2. DELETE puts the commitment's own committed row back. Issuing the PO
 *     voided it (superseded), and deleting the PO cascades the PO's own row
 *     away, so without this the vendor's committed cost drops to zero while
 *     the commitment is still live.
 *
 * The DB half calls lib/purchase-order-ledger.ts, the exact module the route
 * calls, not a copy of its logic. The source half pins the parts that only
 * exist in the route file (auth seam, status guard, invoice guard, 404s).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { startDatabase } from "./helpers/ephemeral-db";
import { shouldRestoreCommitmentLedger } from "../../lib/purchase-order-ledger";

const ROUTE = "app/api/purchase-orders/[id]/route.ts";
const raw = readFileSync(join(process.cwd(), ROUTE), "utf8");
/** The route's comments quote its own call sites; only real code counts. */
const source = raw
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

// ─────────────────────────────────────────────────────────────
// Source invariants: the seam, the guards, the tenancy answer
// ─────────────────────────────────────────────────────────────

test("the detail route sits on the same auth seam as the rest of the PO write path", () => {
  assert.equal(
    (source.match(/requireAdminUser\(\{ adminOnly: true \}\)/g) ?? []).length,
    3,
    "GET, PATCH, and DELETE each enter through requireAdminUser({ adminOnly: true })",
  );
  for (const verb of ["GET", "PATCH", "DELETE"]) {
    assert.match(
      source,
      new RegExp(`export const ${verb} = withTenantRoute\\(${verb}_inner\\)`),
      `${verb} must be wrapped by withTenantRoute`,
    );
  }
});

test("a foreign tenant's PO is 404, never 403", () => {
  assert.equal(
    (source.match(/findFirst/g) ?? []).length,
    3,
    "scoped bare-id lookups use findFirst; findUnique bypasses tenant scoping",
  );
  assert.doesNotMatch(source, /findUnique/);
  assert.equal(
    (source.match(/status: 404/g) ?? []).length,
    3,
    "each verb answers 404 for a row it cannot see",
  );
  assert.doesNotMatch(
    source,
    /status: 403/,
    "403 confirms the row exists to a caller who should not know that",
  );
  assert.equal(
    (source.match(/assertProjectTenant\(po\.projectId, auth\.tenantId\)/g) ?? []).length,
    2,
    "the write verbs re-check the project's tenant, as the donor does",
  );
});

test("editing is refused unless the PO is still issued, and deleting is refused once invoiced", () => {
  assert.match(source, /po\.status !== "issued"/);
  assert.match(source, /Cannot edit PO in status \$\{po\.status\}/);
  assert.match(source, /po\._count\.invoices > 0/);
  assert.match(
    source,
    /Cannot delete PO with invoices, cancel it instead/,
    "the caller has to be pointed at the path that keeps the audit trail",
  );
});

test("money crosses the boundary as integer cents", () => {
  assert.match(source, /amountCents: z\.number\(\)\.int\(\)\.positive\(\)\.optional\(\)/);
  assert.doesNotMatch(source, /parseInt/);
  assert.doesNotMatch(source, /parseFloat/);
  assert.doesNotMatch(
    source,
    /\bamount\b\s*:/,
    "the donor's float-dollar `amount` must not survive the clone",
  );
});

test("an amount edit and its ledger row move together or not at all", () => {
  const patch = source.slice(
    source.indexOf("async function PATCH_inner"),
    source.indexOf("async function DELETE_inner"),
  );
  const txStart = patch.indexOf("prisma.$transaction");
  assert.ok(txStart > -1, "the PATCH write must be transactional");
  assert.ok(
    patch.indexOf("tx.purchaseOrder.update") > txStart,
    "the PO update belongs inside the transaction",
  );
  assert.ok(
    patch.indexOf("writeCommitmentLedgerEntry(") > txStart,
    "so does the ledger correction, or a crash between them leaves them disagreeing",
  );
  assert.match(
    patch,
    /writeCommitmentLedgerEntry\([\s\S]{0,400}tx,\s*\)/,
    "the ledger write must take the transaction client, not the ambient prisma",
  );
  assert.match(patch, /amountCents: next\.amountCents/, "the ledger takes the NEW amount");
});

test("deleting a PO restores the commitment's ledger row in the same transaction", () => {
  const del = source.slice(source.indexOf("async function DELETE_inner"));
  const txStart = del.indexOf("prisma.$transaction");
  assert.ok(txStart > -1);
  assert.ok(del.indexOf("tx.purchaseOrder.delete") > txStart);
  assert.ok(
    del.indexOf("restoreCommitmentLedgerAfterPurchaseOrderDelete") > txStart,
    "the restore has to be in the delete's transaction or the money can vanish on a partial failure",
  );
});

// ─────────────────────────────────────────────────────────────
// The restore predicate
// ─────────────────────────────────────────────────────────────

test("the commitment's row comes back only when nothing else stands in for it", () => {
  assert.equal(
    shouldRestoreCommitmentLedger({
      liveSiblingPurchaseOrders: 0,
      commitmentStatus: "booked",
    }),
    true,
  );
  assert.equal(
    shouldRestoreCommitmentLedger({
      liveSiblingPurchaseOrders: 1,
      commitmentStatus: "booked",
    }),
    false,
    "a live sibling PO already carries a committed row; restoring would double-count",
  );
  assert.equal(
    shouldRestoreCommitmentLedger({
      liveSiblingPurchaseOrders: 0,
      commitmentStatus: "cancelled",
    }),
    false,
    "a cancelled commitment is meant to read as zero committed cost",
  );
});

// ─────────────────────────────────────────────────────────────
// The ledger, on a real database
// ─────────────────────────────────────────────────────────────

test("PO detail writes keep committed cost honest", async (t) => {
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
    const {
      writeCommitmentLedgerEntry,
      voidCommitmentLedgerEntry,
      reconcileCommitmentLedgerEntry,
      commitmentTotals,
    } = await import("../../lib/commitment-ledger");
    const { restoreCommitmentLedgerAfterPurchaseOrderDelete } = await import(
      "../../lib/purchase-order-ledger"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "po-detail", name: "PO Detail" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const vendor = await prismaUnsafe.vendor.create({
      data: { tenantId: tenant.id, name: "Lighting Co", category: "Grip & Electric" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    // Each subtest gets its own project so commitmentTotals() in one can never
    // read rows another left behind.
    const createProject = (name: string) =>
      prismaUnsafe.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name },
      });

    /** Exactly what POST /api/purchase-orders composes at issue time. */
    async function issue(commitmentId: string, number: string, amountCents: number) {
      const commitment = await prisma.vendorCommitment.findFirstOrThrow({
        where: { id: commitmentId },
        select: {
          id: true,
          projectId: true,
          vendor: { select: { name: true, category: true } },
        },
      });
      return prisma.$transaction(async (tx) => {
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

    async function seedCommitment(projectId: string, rateCents: number) {
      const commitment = await prisma.vendorCommitment.create({
        data: {
          tenantId: tenant.id,
          vendorId: vendor.id,
          projectId,
          status: "booked",
          description: "Lighting package",
          rateCents,
        },
      });
      await reconcileCommitmentLedgerEntry(
        {
          projectId,
          sourceType: "vendor_commitment",
          sourceId: commitment.id,
          lifecycleStage: "committed",
          label: commitment.description,
          amountCents: rateCents,
          currency: commitment.currency,
        },
        "Vendor commitment created",
        undefined,
      );
      return commitment;
    }

    await t.test("editing the amount corrects the PO's committed row in place", async () => {
      await asTenant(async () => {
        const project = await createProject("Patch project");
        const commitment = await seedCommitment(project.id, 500_00);
        const po = await issue(commitment.id, "PO-00001", 500_00);

        assert.deepEqual(await commitmentTotals(project.id), { committed: 500_00 });

        // The PATCH transaction body.
        await prisma.$transaction(async (tx) => {
          const next = await tx.purchaseOrder.update({
            where: { id: po.id },
            data: { amountCents: 725_00 },
          });
          await writeCommitmentLedgerEntry(
            {
              projectId: project.id,
              sourceType: "purchase_order",
              sourceId: po.id,
              lifecycleStage: "committed",
              department: vendor.category,
              label: `${next.number}: PO to ${vendor.name}`,
              amountCents: next.amountCents,
              currency: next.currency,
            },
            tx,
          );
        });

        // Corrected in place, not appended: still one live row for the PO.
        const rows = await prisma.commitmentLedgerEntry.findMany({
          where: { sourceType: "purchase_order", sourceId: po.id },
        });
        assert.equal(rows.length, 1, "the upsert key must correct, not duplicate");
        assert.equal(rows[0].amountCents, 725_00);
        assert.equal(rows[0].voidedAt, null);
        assert.deepEqual(
          await commitmentTotals(project.id),
          { committed: 725_00 },
          "committed cost follows the PO the producer is looking at",
        );
      });
    });

    await t.test("deleting the only PO gives the commitment its money back", async () => {
      await asTenant(async () => {
        const project = await createProject("Delete project");
        const commitment = await seedCommitment(project.id, 400_00);
        const po = await issue(commitment.id, "PO-00001", 400_00);

        assert.deepEqual(await commitmentTotals(project.id), { committed: 400_00 });

        const detail = await prisma.purchaseOrder.findFirstOrThrow({
          where: { id: po.id },
          select: {
            number: true,
            commitment: {
              select: {
                id: true,
                projectId: true,
                status: true,
                description: true,
                rateCents: true,
                currency: true,
              },
            },
          },
        });

        const restored = await prisma.$transaction(async (tx) => {
          await tx.purchaseOrder.delete({ where: { id: po.id } });
          return restoreCommitmentLedgerAfterPurchaseOrderDelete(
            {
              tenantId: tenant.id,
              commitment: detail.commitment,
              purchaseOrderNumber: detail.number,
            },
            tx,
          );
        });

        assert.equal(restored, true);
        assert.deepEqual(
          await commitmentTotals(project.id),
          { committed: 400_00 },
          "without the restore this reads 0 while the commitment is still live",
        );
        const poRows = await prisma.commitmentLedgerEntry.count({
          where: { sourceType: "purchase_order", sourceId: po.id },
        });
        assert.equal(poRows, 0, "the PO's own row cascades away with the PO");
      });
    });

    await t.test("deleting one of two POs does not double-count the commitment", async () => {
      await asTenant(async () => {
        const project = await createProject("Sibling project");
        const commitment = await seedCommitment(project.id, 900_00);
        const first = await issue(commitment.id, "PO-00001", 300_00);
        await issue(commitment.id, "PO-00002", 600_00);

        assert.deepEqual(await commitmentTotals(project.id), { committed: 900_00 });

        const detail = await prisma.purchaseOrder.findFirstOrThrow({
          where: { id: first.id },
          select: {
            number: true,
            commitment: {
              select: {
                id: true,
                projectId: true,
                status: true,
                description: true,
                rateCents: true,
                currency: true,
              },
            },
          },
        });

        const restored = await prisma.$transaction(async (tx) => {
          await tx.purchaseOrder.delete({ where: { id: first.id } });
          return restoreCommitmentLedgerAfterPurchaseOrderDelete(
            {
              tenantId: tenant.id,
              commitment: detail.commitment,
              purchaseOrderNumber: detail.number,
            },
            tx,
          );
        });

        assert.equal(restored, false, "PO-00002 still carries a live committed row");
        assert.deepEqual(
          await commitmentTotals(project.id),
          { committed: 600_00 },
          "only the deleted PO's amount leaves; the commitment's row stays superseded",
        );
      });
    });

    await t.test("a cancelled commitment stays at zero committed cost", async () => {
      await asTenant(async () => {
        const project = await createProject("Cancelled commitment project");
        const commitment = await seedCommitment(project.id, 250_00);
        const po = await issue(commitment.id, "PO-00001", 250_00);
        await prisma.vendorCommitment.update({
          where: { id: commitment.id },
          data: { status: "cancelled" },
        });

        const detail = await prisma.purchaseOrder.findFirstOrThrow({
          where: { id: po.id },
          select: {
            number: true,
            commitment: {
              select: {
                id: true,
                projectId: true,
                status: true,
                description: true,
                rateCents: true,
                currency: true,
              },
            },
          },
        });

        const restored = await prisma.$transaction(async (tx) => {
          await tx.purchaseOrder.delete({ where: { id: po.id } });
          return restoreCommitmentLedgerAfterPurchaseOrderDelete(
            {
              tenantId: tenant.id,
              commitment: detail.commitment,
              purchaseOrderNumber: detail.number,
            },
            tx,
          );
        });

        assert.equal(restored, false);
        assert.deepEqual(await commitmentTotals(project.id), {});
      });
    });
  } finally {
    await db.stop();
  }
});
