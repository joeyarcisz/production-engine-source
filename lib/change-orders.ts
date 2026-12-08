import type { ChangeOrderStatus } from "@prisma/client";
// The allocator takes its client as a transaction argument, so nothing here
// constructs one. Matches lib/po-number.ts.
import {
  highestAllocatedSequenceNumber,
  takeAdvisoryTransactionLock,
  type PrismaTransactionClient,
} from "@/lib/sequence-number";

const transitions: Record<ChangeOrderStatus, readonly ChangeOrderStatus[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["approved", "rejected", "cancelled"],
  approved: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionChangeOrder(
  from: ChangeOrderStatus,
  to: ChangeOrderStatus,
) {
  return transitions[from].includes(to);
}

/**
 * Every state that is allowed to become `to`.
 *
 * This is the WHERE predicate for a guarded `updateMany`, and it exists because
 * `canTransitionChangeOrder` alone cannot hold the rule. A route reads the
 * order, decides the transition is legal, then writes, and between those two
 * statements another request can move the same order somewhere else. An
 * unguarded `update` writes anyway: two producers hitting Approve and Reject
 * together both pass their check, and the second write silently wins over a
 * decision that was already recorded.
 *
 * Putting the from-states in the WHERE makes the check and the write one
 * operation. A zero-row result means someone got there first, which is a 409,
 * not a success.
 */
export function changeOrderStatesThatCanTransitionTo(
  to: ChangeOrderStatus,
): ChangeOrderStatus[] {
  return (Object.keys(transitions) as ChangeOrderStatus[]).filter((from) =>
    transitions[from].includes(to),
  );
}

/** The transaction client `prisma.$transaction(async (tx) => ...)` hands out. */
export type ChangeOrderNumberTx = PrismaTransactionClient;

/** Digits the sequence number is padded to. `CO-007`. */
export const CHANGE_ORDER_NUMBER_PAD = 3;

/** Every change-order number this allocator mints starts here. */
export const CHANGE_ORDER_NUMBER_PREFIX = "CO-";

/**
 * Highest change-order sequence already allocated on this project, or 0.
 *
 * The shared reader (lib/sequence-number.ts) with this module's prefix already
 * applied. Three-digit padding puts the lexical-sort bug it avoids within
 * reach: it bites at the 1000th change order on a single project, where
 * "CO-999" sorts above "CO-1000", and that bug, plus the malformed row that
 * would otherwise mint a NaN, is explained there.
 */
export function highestAllocatedChangeOrderNumber(
  numbers: readonly (string | null)[],
  prefix: string = CHANGE_ORDER_NUMBER_PREFIX,
): number {
  return highestAllocatedSequenceNumber(numbers, prefix);
}

/**
 * Allocate the next change-order number for `projectId`, holding a
 * transaction-scoped advisory lock across the read-modify-write.
 *
 * MUST be called from inside the transaction that creates the ChangeOrder.
 * `pg_advisory_xact_lock` releases on commit OR rollback, so allocating in one
 * transaction and inserting in another holds no lock at the only moment that
 * matters. The previous version did exactly that: it read the high-water mark
 * on the global client with no transaction at all, so two producers submitting
 * a change order on the same project at the same moment computed the same
 * number and the loser got a 409.
 *
 * Same approach as lib/estimate-number.ts (2026-05-18 P1-9 audit) and
 * lib/po-number.ts. The lock key is per tenant AND per project, matching the
 * unique constraint, so projects do not serialize against each other.
 */
export async function allocateChangeOrderNumberInTx(
  tx: ChangeOrderNumberTx,
  tenantId: string,
  projectId: string,
): Promise<string> {
  // Serialize every allocator for this tenant+project. Held until the
  // surrounding transaction ends; no cleanup path to forget.
  await takeAdvisoryTransactionLock(
    tx,
    `change_order_number:${tenantId}:${projectId}`,
  );

  // Tenant-scoped by the Prisma extension (lib/tenant-scope.ts), same as every
  // other read on `tx`.
  const existing = await tx.changeOrder.findMany({
    where: { projectId },
    select: { number: true },
  });

  const next =
    highestAllocatedChangeOrderNumber(existing.map((row) => row.number)) + 1;

  return `${CHANGE_ORDER_NUMBER_PREFIX}${String(next).padStart(
    CHANGE_ORDER_NUMBER_PAD,
    "0",
  )}`;
}

export function changeOrderBillingState(input: {
  invoicedClientInvoiceId: string | null;
  invoicedClientInvoice: { status: string } | null;
}) {
  if (!input.invoicedClientInvoiceId || !input.invoicedClientInvoice) {
    return "unbilled" as const;
  }
  if (input.invoicedClientInvoice.status === "void") return "unbilled" as const;
  if (input.invoicedClientInvoice.status === "paid")
    return "recovered" as const;
  return "attached" as const;
}
