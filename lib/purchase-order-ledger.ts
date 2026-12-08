/**
 * The ledger consequence of removing a purchase order.
 *
 * Issuing a PO voids the commitment's own "committed" ledger row: the PO
 * supersedes it, and commitmentTotals() sums across sourceType, so leaving
 * both live would double-count the vendor's spend. Deleting the PO cascades
 * its own row away (CommitmentLedgerEntry.purchaseOrderId is onDelete:
 * Cascade). If nothing puts the commitment's row back, the vendor's committed
 * cost silently falls to zero while the commitment is still live: the money
 * vanishes from the project with no audit trail saying it did.
 *
 * This lives outside the route so the decision and the write are the exact
 * code a test can call, rather than a copy of it.
 */
import type { LedgerLifecycleStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";

/**
 * Every read and write here runs on the CALLER'S transaction client. Reaching
 * for the ambient `prisma` instead would issue a second connection's query
 * while an interactive transaction is open on the first, a deadlock the
 * moment the pool is at its limit, which is exactly what the single-session
 * test Postgres reproduces.
 */
export type PurchaseOrderLedgerTx = Parameters<
  typeof reconcileCommitmentLedgerEntry
>[2] &
  Pick<typeof prisma, "purchaseOrder" | "project">;

export type CommitmentLedgerRestoreInput = {
  id: string;
  projectId: string;
  status: string;
  description: string;
  rateCents: number | null;
  currency: string;
};

/**
 * Restore only when nothing else is standing in for the commitment's row.
 *
 *  - a sibling PO that is not cancelled still carries its own live committed
 *    row, so restoring here as well would double-count that vendor;
 *  - a cancelled commitment is meant to read as zero committed cost.
 *
 * Both inputs are read from current state rather than assumed, so this holds
 * whichever way the issue-time supersession rule settles.
 */
export function shouldRestoreCommitmentLedger(input: {
  liveSiblingPurchaseOrders: number;
  commitmentStatus: string;
}): boolean {
  return (
    input.liveSiblingPurchaseOrders === 0 && input.commitmentStatus !== "cancelled"
  );
}

/** The stage rule the vendor-commitment routes use, kept identical on purpose. */
export function commitmentLedgerStage(status: string): LedgerLifecycleStage {
  return status === "proposed" ? "expected" : "committed";
}

/**
 * Call INSIDE the same transaction as the PO delete. Returns whether the
 * commitment's row was put back, which the route reports to the caller so a
 * producer's UI can say what happened to the committed number.
 */
export async function restoreCommitmentLedgerAfterPurchaseOrderDelete(
  args: {
    tenantId: string;
    commitment: CommitmentLedgerRestoreInput;
    purchaseOrderNumber: string;
  },
  tx: PurchaseOrderLedgerTx,
): Promise<boolean> {
  // H5 pre-flight. The caller loads this commitment through a tenant-scoped
  // findFirst, so projectId is already server-derived, but that reasoning
  // lives in the caller, not here, and a future caller could be sloppier. The
  // scoped delegate makes a foreign-tenant project return no row, so this
  // throws rather than letting a ledger row attach across tenants. It costs
  // one indexed read on a path that runs once per PO deletion, on the
  // transaction's own connection.
  await assertRelationTenantOrThrow(
    tx.project,
    args.commitment.projectId,
    "Project",
  );

  const liveSiblingPurchaseOrders = await tx.purchaseOrder.count({
    where: {
      tenantId: args.tenantId,
      commitmentId: args.commitment.id,
      status: { not: "cancelled" },
    },
  });

  const restore = shouldRestoreCommitmentLedger({
    liveSiblingPurchaseOrders,
    commitmentStatus: args.commitment.status,
  });
  if (!restore) return false;

  await reconcileCommitmentLedgerEntry(
    {
      projectId: args.commitment.projectId,
      sourceType: "vendor_commitment",
      sourceId: args.commitment.id,
      lifecycleStage: commitmentLedgerStage(args.commitment.status),
      label: args.commitment.description,
      amountCents: args.commitment.rateCents ?? 0,
      currency: args.commitment.currency,
    },
    `PO ${args.purchaseOrderNumber} deleted`,
    tx,
  );
  return true;
}
