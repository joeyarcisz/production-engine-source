import {
  highestAllocatedSequenceNumber,
  takeAdvisoryTransactionLock,
  type PrismaTransactionClient,
} from "@/lib/sequence-number";

/**
 * The ONE purchase-order number allocator.
 *
 * This used to read the highest existing number on the GLOBAL prisma client,
 * outside any transaction, and leave the DB's
 * `@@unique([tenantId, projectId, number])` to be the concurrency guard: two
 * producers issuing a PO on the same project at the same moment computed the
 * same next number, the loser's insert threw P2002, and the route turned that
 * into "PO number collision, please retry", a 409 shown to a producer who did
 * nothing wrong and whose only recourse was to press the button again.
 *
 * lib/estimate-number.ts already solved this exact problem under the 2026-05-18
 * P1-9 audit, with a transaction-scoped advisory lock. This is the same
 * approach applied to the same shape of read-modify-write, so the allocators in
 * this codebase stop disagreeing about how numbering works.
 *
 * The lock is per tenant AND per project, matching the unique constraint.
 * Keying on the tenant alone would serialize every project's numbering against
 * every other project's, a throughput bottleneck with no correctness benefit:
 * numbers only have to be unique within a project.
 *
 * The unique index stays as a backstop and the route still maps P2002 to a 409.
 * That path is now only reachable by a row this allocator did not mint (a
 * hand-edit, an import), not by ordinary concurrent issuance.
 *
 * The reading and the locking themselves live in lib/sequence-number.ts, shared
 * with the estimate and change-order allocators, because three copies of the
 * same fix is how one of them drifts. The lexical-sort and NaN bugs are
 * explained there.
 */

/** The transaction client `prisma.$transaction(async (tx) => ...)` hands out. */
export type PurchaseOrderNumberTx = PrismaTransactionClient;

/** Digits the sequence number is padded to. `PO-00007`. */
export const PURCHASE_ORDER_NUMBER_PAD = 5;

/** Every PO number this allocator mints starts here. */
export const PURCHASE_ORDER_NUMBER_PREFIX = "PO-";

/**
 * Highest sequence number already allocated on this project, or 0.
 *
 * The shared reader (lib/sequence-number.ts) with this module's prefix already
 * applied, so callers that only ever number POs do not have to repeat it. The
 * lexical sort that breaks past PO-99999 and the malformed row that would
 * otherwise mint a NaN are both handled there.
 */
export function highestAllocatedPurchaseOrderNumber(
  numbers: readonly (string | null)[],
  prefix: string = PURCHASE_ORDER_NUMBER_PREFIX,
): number {
  return highestAllocatedSequenceNumber(numbers, prefix);
}

/**
 * Allocate the next PO number for `projectId`, holding a transaction-scoped
 * advisory lock across the read-modify-write.
 *
 * MUST be called from inside the transaction that creates the PurchaseOrder.
 * `pg_advisory_xact_lock` releases on commit OR rollback, so a caller that
 * allocates in one transaction and inserts in another holds no lock at the
 * moment that matters and is back to the race this function exists to close.
 * That is exactly what the previous version did.
 */
export async function allocatePurchaseOrderNumberInTx(
  tx: PurchaseOrderNumberTx,
  tenantId: string,
  projectId: string,
): Promise<string> {
  // Serialize every allocator for this tenant+project. Held until the
  // surrounding transaction ends; no cleanup path to forget.
  await takeAdvisoryTransactionLock(
    tx,
    `purchase_order_number:${tenantId}:${projectId}`,
  );

  // Tenant-scoped by the Prisma extension (lib/tenant-scope.ts), same as every
  // other read on `tx`.
  const existing = await tx.purchaseOrder.findMany({
    where: { projectId },
    select: { number: true },
  });

  const next =
    highestAllocatedPurchaseOrderNumber(existing.map((row) => row.number)) + 1;

  return `${PURCHASE_ORDER_NUMBER_PREFIX}${String(next).padStart(
    PURCHASE_ORDER_NUMBER_PAD,
    "0",
  )}`;
}
