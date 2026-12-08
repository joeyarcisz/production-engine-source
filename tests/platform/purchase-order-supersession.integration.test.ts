/**
 * Purchase-order supersession: the INVERSE edges.
 *
 * Issuing a PO voids the vendor commitment's own committed ledger row and
 * writes the PO's, because commitmentTotals() sums every live row across all
 * source types and two live rows for the same vendor money is a double count.
 * That edge only ever ran forwards. This suite pins the three sequences that
 * run it backwards, on a real database:
 *
 *   1. cancel the PO      -> the still-booked commitment gets its figure back,
 *                            it does not drop to zero
 *   2. edit the commitment -> the superseded row stays voided, the money is
 *                            still counted once, not twice
 *   3. cancel the commitment while a PO is live -> refused, naming the PO,
 *                            rather than silently stranding the PO's money
 *
 * Against the pre-fix tree every subtest below failed with a concrete wrong
 * total (0 instead of 250000; 500000 instead of 250000; 250000 instead of 0),
 * captured before lib/purchase-order-supersession.ts existed.
 *
 * A fourth subtest rides along because it turns on the same helper: a
 * `proposed` commitment stages its ledger row at `expected`, so an offer the
 * vendor has not accepted stays out of committed spend until it is booked. It
 * lives here rather than in a file of its own because every suite that calls
 * startDatabase() stands up its own pglite instance, and the run has enough of
 * them already.
 *
 * The helpers transcribe the route transactions rather than calling the Next
 * handlers (those need a request-scoped cookie jar). The single line each
 * route adds, syncCommitmentSupersession / livePurchaseOrderForCommitment,
 * is the shared code under test, and
 * tests/platform/purchase-orders-wiring.test.ts asserts the routes still call
 * it, so the two cannot drift apart silently.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("purchase-order supersession keeps committed cost counted exactly once", async (t) => {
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
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { allocatePurchaseOrderNumberInTx } = await import("../../lib/po-number");
    const {
      writeCommitmentLedgerEntry,
      voidCommitmentLedgerEntry,
      reconcileCommitmentLedgerEntry,
      commitmentTotals,
    } = await import("../../lib/commitment-ledger");
    const {
      livePurchaseOrderForCommitment,
      syncCommitmentSupersession,
      commitmentLedgerStage,
    } = await import("../../lib/purchase-order-supersession");
    const { transitionVendorCommitment } = await import(
      "../../lib/vendor-commitment-detail"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "po-supersession", name: "PO Supersession" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Unassigned", isDefault: true },
    });
    const vendor = await prismaUnsafe.vendor.create({
      data: {
        tenantId: tenant.id,
        name: "Grip Truck Co",
        category: "Grip & Electric",
      },
    });

    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    // One project per subtest: commitmentTotals() is project-wide, so shared
    // fixtures would let one sequence's leftovers score another's assertions.
    const createProject = (name: string) =>
      prismaUnsafe.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name },
      });

    /** Mirrors POST /api/vendor-commitments' transaction. */
    async function createCommitment(
      projectId: string,
      description: string,
      rateCents: number,
      status: "proposed" | "booked" | "active" | "fulfilled" = "booked",
    ) {
      return prisma.$transaction(async (tx) => {
        const created = await tx.vendorCommitment.create({
          data: {
            tenantId: tenant.id,
            vendorId: vendor.id,
            projectId,
            status,
            description,
            rateCents,
          },
        });
        await reconcileCommitmentLedgerEntry(
          {
            projectId: created.projectId,
            sourceType: "vendor_commitment",
            sourceId: created.id,
            lifecycleStage: commitmentLedgerStage(created.status),
            label: created.description,
            amountCents: created.rateCents ?? 0,
            currency: created.currency,
          },
          "Vendor commitment created",
          tx,
        );
        return created;
      });
    }

    /** Mirrors POST /api/purchase-orders' transaction. */
    async function issuePurchaseOrder(
      commitmentId: string,
      amountCents: number,
    ) {
      const commitment = await prisma.vendorCommitment.findFirstOrThrow({
        where: { id: commitmentId },
        select: {
          id: true,
          projectId: true,
          vendor: { select: { name: true, category: true } },
        },
      });
      return prisma.$transaction(async (tx) => {
        // Inside the transaction, exactly like the route: the allocator's
        // advisory lock is transaction-scoped and means nothing to a caller
        // that allocates first and inserts later.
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

    /** Mirrors POST /api/purchase-orders/[id]/cancel's transaction. */
    async function cancelPurchaseOrder(purchaseOrderId: string) {
      const po = await prisma.purchaseOrder.findFirstOrThrow({
        where: { id: purchaseOrderId },
      });
      return prisma.$transaction(async (tx) => {
        const result = await tx.purchaseOrder.update({
          where: { id: purchaseOrderId },
          data: { status: "cancelled" },
        });
        await voidCommitmentLedgerEntry(
          "purchase_order",
          purchaseOrderId,
          `Cancelled ${po.number}`,
          tx,
        );
        await syncCommitmentSupersession(
          po.commitmentId,
          `Restored after ${po.number} was cancelled`,
          tx,
        );
        return result;
      });
    }

    /** Mirrors PATCH /api/vendor-commitments/[id]'s non-cancel branch. */
    async function patchCommitment(
      id: string,
      data: {
        status?: "booked" | "active" | "fulfilled";
        rateCents?: number;
        description?: string;
      },
    ) {
      return prisma.$transaction(async (tx) => {
        const updated = await tx.vendorCommitment.update({
          where: { id },
          data,
        });
        await syncCommitmentSupersession(
          id,
          `Vendor commitment moved to ${updated.status}`,
          tx,
        );
        return updated;
      });
    }

    /** Mirrors POST /api/vendor-commitments/[id]/cancel: guard, then void. */
    async function cancelCommitment(id: string) {
      const livePurchaseOrder = await livePurchaseOrderForCommitment(id);
      if (livePurchaseOrder) {
        return {
          refused: true as const,
          error: `Cancel purchase order ${livePurchaseOrder.number} first`,
        };
      }
      await prisma.$transaction(async (tx) => {
        await tx.vendorCommitment.update({
          where: { id },
          data: { status: "cancelled" },
        });
        await voidCommitmentLedgerEntry(
          "vendor_commitment",
          id,
          "Vendor commitment cancelled",
          tx,
        );
      });
      return { refused: false as const };
    }

    const liveRows = (projectId: string) =>
      prisma.commitmentLedgerEntry.findMany({
        where: { projectId, voidedAt: null },
        orderBy: { createdAt: "asc" },
      });

    await t.test(
      "issuing a PO counts the vendor's money once, not twice",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Issue once");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          assert.equal((await commitmentTotals(project.id)).committed, 250_000);

          const po = await issuePurchaseOrder(commitment.id, 250_000);

          assert.equal(
            (await commitmentTotals(project.id)).committed,
            250_000,
            "the PO replaces the commitment's figure, it does not add to it",
          );
          const rows = await liveRows(project.id);
          assert.deepEqual(
            rows.map((row) => row.sourceType),
            ["purchase_order"],
            "exactly one live row, owned by the PO",
          );
          assert.equal(rows[0]?.sourceId, po.id);
        });
      },
    );

    await t.test(
      "cancelling the PO returns the figure to the commitment, not to zero",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Cancel PO restores");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          const po = await issuePurchaseOrder(commitment.id, 250_000);

          await cancelPurchaseOrder(po.id);

          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            250_000,
            "the vendor is still booked, so the project is still committed to the money",
          );
          const rows = await liveRows(project.id);
          assert.deepEqual(
            rows.map((row) => row.sourceType),
            ["vendor_commitment"],
            "the commitment owns its figure again",
          );
          assert.equal(rows[0]?.amountCents, 250_000);

          const poRow = await prisma.commitmentLedgerEntry.findFirst({
            where: { sourceType: "purchase_order", sourceId: po.id },
          });
          assert.ok(poRow?.voidedAt, "the PO's own row must stay voided");
          assert.equal(poRow?.voidReason, `Cancelled ${po.number}`);
        });
      },
    );

    await t.test(
      "the restored figure is the commitment's own amount, not the PO's",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Restore uses commitment amount");
          // A PO is frequently cut for a different figure than the estimate it
          // formalizes. Once the PO is gone, the commitment's own number is
          // the only one anybody agreed to.
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          const po = await issuePurchaseOrder(commitment.id, 310_000);
          assert.equal((await commitmentTotals(project.id)).committed, 310_000);

          await cancelPurchaseOrder(po.id);

          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            250_000,
          );
        });
      },
    );

    await t.test(
      "editing the commitment after a PO exists still counts the money once",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Edit after PO");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          const po = await issuePurchaseOrder(commitment.id, 250_000);

          // The ordinary next action on a booked vendor once the PO is out.
          await patchCommitment(commitment.id, { status: "active" });

          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            250_000,
            "booked -> active must not resurrect the superseded commitment row",
          );
          const rows = await liveRows(project.id);
          assert.deepEqual(rows.map((row) => row.sourceType), [
            "purchase_order",
          ]);

          const commitmentRow = await prisma.commitmentLedgerEntry.findFirst({
            where: {
              sourceType: "vendor_commitment",
              sourceId: commitment.id,
            },
          });
          assert.ok(commitmentRow?.voidedAt);
          assert.equal(
            commitmentRow?.voidReason,
            `Superseded by PO ${po.number}`,
          );

          // A money edit is the same hazard: rateCents flows into the upsert
          // that clears voidedAt.
          await patchCommitment(commitment.id, { rateCents: 260_000 });
          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            250_000,
            "a rate edit must not resurrect the superseded row either",
          );

          // ...but it must be the edited figure that comes back when the PO
          // goes away.
          await cancelPurchaseOrder(po.id);
          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            260_000,
          );
        });
      },
    );

    await t.test(
      "cancelling a commitment with a live PO is refused, naming the PO",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Cancel commitment refused");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          const po = await issuePurchaseOrder(commitment.id, 250_000);

          const refusal = await cancelCommitment(commitment.id);
          assert.equal(refusal.refused, true);
          assert.equal(
            refusal.error,
            `Cancel purchase order ${po.number} first`,
            "the refusal must name the actual next step, not just say no",
          );
          assert.match(po.number, /^PO-\d{5,}$/);

          const stillOpen = await prisma.vendorCommitment.findFirstOrThrow({
            where: { id: commitment.id },
          });
          assert.equal(
            stillOpen.status,
            "booked",
            "a refused cancel must not half-apply",
          );
          assert.equal((await commitmentTotals(project.id)).committed, 250_000);

          // Doing it in the named order works and lands on zero.
          await cancelPurchaseOrder(po.id);
          const second = await cancelCommitment(commitment.id);
          assert.equal(second.refused, false);
          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            0,
            "a cancelled commitment with no live PO contributes nothing",
          );
          assert.deepEqual(await liveRows(project.id), []);
        });
      },
    );

    await t.test(
      "an already-cancelled PO does not block cancelling the commitment",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Dead PO does not block");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          const po = await issuePurchaseOrder(commitment.id, 250_000);
          await cancelPurchaseOrder(po.id);

          assert.equal(
            await livePurchaseOrderForCommitment(commitment.id),
            null,
            "a cancelled PO owns no money, so it cannot be a reason to refuse",
          );
          const result = await cancelCommitment(commitment.id);
          assert.equal(result.refused, false);
          assert.equal((await commitmentTotals(project.id)).committed ?? 0, 0);
        });
      },
    );

    await t.test(
      "a booked commitment's row returns to committed when its PO is cancelled",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Booked stage");
          const commitment = await createCommitment(
            project.id,
            "Scout day",
            100_000,
            "booked",
          );
          assert.equal((await commitmentTotals(project.id)).committed, 100_000);

          const po = await issuePurchaseOrder(commitment.id, 100_000);
          let totals = await commitmentTotals(project.id);
          assert.equal(totals.committed ?? 0, 100_000);

          await cancelPurchaseOrder(po.id);
          totals = await commitmentTotals(project.id);
          assert.equal(
            totals.committed ?? 0,
            100_000,
            "the commitment must carry the money again after its PO is cancelled",
          );
        });
      },
    );

    await t.test(
      "two POs on one commitment sum to the POs; cancelling one keeps the other authoritative",
      async () => {
        await asTenant(async () => {
          // Splitting one commitment across two POs is legitimate (a deposit
          // PO plus a balance PO, or two rental windows). While any PO is
          // live the POs collectively own the figure, so the committed total
          // is their sum and the commitment's own estimate stays superseded.
          const project = await createProject("Two POs");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            300_000,
          );
          const first = await issuePurchaseOrder(commitment.id, 200_000);
          const second = await issuePurchaseOrder(commitment.id, 100_000);

          assert.equal(
            (await commitmentTotals(project.id)).committed,
            300_000,
            "the sum of the live POs, with the commitment's own row voided",
          );
          assert.equal(
            (await livePurchaseOrderForCommitment(commitment.id))?.id,
            first.id,
            "the oldest live PO is the one a refusal names",
          );

          await cancelPurchaseOrder(second.id);
          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            200_000,
            "one live PO still owns the figure, so nothing is restored yet",
          );
          const midRows = await liveRows(project.id);
          assert.deepEqual(midRows.map((row) => row.sourceType), [
            "purchase_order",
          ]);
          assert.equal(midRows[0]?.sourceId, first.id);

          await cancelPurchaseOrder(first.id);
          assert.equal(
            (await commitmentTotals(project.id)).committed ?? 0,
            300_000,
            "no live PO left, so the commitment's own figure returns",
          );
          const endRows = await liveRows(project.id);
          assert.deepEqual(endRows.map((row) => row.sourceType), [
            "vendor_commitment",
          ]);
        });
      },
    );

    await t.test(
      "restored amounts are exact integer cents through the whole round trip",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Integer cents");
          // 1247.01 and 833.33 both drift if anything divides to dollars and
          // multiplies back.
          const commitment = await createCommitment(
            project.id,
            "Odd-cents package",
            124_701,
          );
          const po = await issuePurchaseOrder(commitment.id, 83_333);
          assert.equal((await commitmentTotals(project.id)).committed, 83_333);

          await cancelPurchaseOrder(po.id);
          const totals = await commitmentTotals(project.id);
          assert.equal(totals.committed, 124_701);
          assert.equal(Number.isInteger(totals.committed), true);

          const restored = await prisma.commitmentLedgerEntry.findFirstOrThrow({
            where: {
              sourceType: "vendor_commitment",
              sourceId: commitment.id,
              voidedAt: null,
            },
          });
          assert.equal(restored.amountCents, 124_701);
          assert.equal(restored.currency, "USD");
        });
      },
    );

    await t.test(
      "sync never revives a cancelled commitment's money",
      async () => {
        await asTenant(async () => {
          const project = await createProject("Cancelled stays cancelled");
          const commitment = await createCommitment(
            project.id,
            "Grip truck package",
            250_000,
          );
          await cancelCommitment(commitment.id);
          assert.equal((await commitmentTotals(project.id)).committed ?? 0, 0);

          // Defensive: a pre-existing row could reach this state, and calling
          // sync on it must be inert rather than re-booking the money.
          await asTenant(() =>
            syncCommitmentSupersession(commitment.id, "defensive re-sync"),
          );
          assert.equal((await commitmentTotals(project.id)).committed ?? 0, 0);
          assert.deepEqual(await liveRows(project.id), []);
        });
      },
    );

    await t.test(
      "supersession never reaches across tenants",
      async () => {
        const other = await prismaUnsafe.tenant.create({
          data: { slug: "po-supersession-other", name: "Other" },
        });
        const otherClient = await prismaUnsafe.client.create({
          data: { tenantId: other.id, name: "Unassigned", isDefault: true },
        });
        const otherProject = await prismaUnsafe.project.create({
          data: {
            tenantId: other.id,
            clientId: otherClient.id,
            name: "Foreign project",
          },
        });
        const otherVendor = await prismaUnsafe.vendor.create({
          data: { tenantId: other.id, name: "Foreign Vendor" },
        });
        const foreignCommitment = await prismaUnsafe.vendorCommitment.create({
          data: {
            tenantId: other.id,
            vendorId: otherVendor.id,
            projectId: otherProject.id,
            status: "booked",
            description: "Foreign commitment",
            rateCents: 900_000,
          },
        });
        await prismaUnsafe.purchaseOrder.create({
          data: {
            tenantId: other.id,
            commitmentId: foreignCommitment.id,
            projectId: otherProject.id,
            number: "PO-00001",
            amountCents: 900_000,
          },
        });

        assert.equal(
          await asTenant(() =>
            livePurchaseOrderForCommitment(foreignCommitment.id),
          ),
          null,
          "a foreign commitment's PO must be invisible inside another tenant's scope",
        );
        assert.equal(
          await asTenant(() =>
            syncCommitmentSupersession(foreignCommitment.id, "cross-tenant"),
          ),
          null,
        );
        assert.equal(
          await prismaUnsafe.commitmentLedgerEntry.count({
            where: { tenantId: other.id },
          }),
          0,
          "no ledger row may be written into another tenant",
        );
      },
    );
    await t.test(
      "a proposed commitment is expected money until it is booked",
      async () => {
        // A proposal is an offer the vendor has not accepted. Written at
        // `committed` like a booking, merely offering work would move money
        // into the project's committed figure, and a producer reading the
        // budget could not tell an agreement from an ask. `expected` is the
        // stage for that, and commitmentTotals() does not sum it into
        // `committed`. Booking then has to void the expected row rather than
        // leave both live and count the vendor twice.
        assert.equal(commitmentLedgerStage("proposed"), "expected");
        assert.equal(commitmentLedgerStage("booked"), "committed");

        const project = await createProject("Proposal job");
        const commitment = await asTenant(async () => {
          const commitment = await createCommitment(
            project.id,
            "2-ton grip truck",
            200_000,
            "proposed",
          );

          const offered = await commitmentTotals(project.id);
          assert.equal(offered.expected, 200_000);
          assert.equal(
            offered.committed ?? 0,
            0,
            "an offer is not committed spend",
          );

          // The ladder is walked, not skipped: proposed has no route to active.
          const skipped = await transitionVendorCommitment(
            commitment.id,
            "active",
          );
          assert.equal(skipped.outcome, "invalid");

          const booked = await transitionVendorCommitment(
            commitment.id,
            "booked",
          );
          assert.equal(booked.outcome, "updated");

          const owed = await commitmentTotals(project.id);
          assert.equal(owed.committed, 200_000);
          assert.equal(
            owed.expected ?? 0,
            0,
            "booking must void the expected row, not count the vendor twice",
          );
          return commitment;
        });

        const after = await prismaUnsafe.vendorCommitment.findUniqueOrThrow({
          where: { id: commitment.id },
        });
        assert.equal(after.status, "booked");
      },
    );
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
