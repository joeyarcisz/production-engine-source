/**
 * The ONE estimate-number allocator.
 *
 * There used to be three. `app/api/estimates/route.ts` held the good one, with
 * a transaction-scoped advisory lock added by the 2026-05-18 P1-9 audit;
 * `app/api/estimates/[id]/duplicate/route.ts` and
 * `lib/scope-estimate-generation.ts` each carried a hand-copied version with no
 * lock at all. Copies of a concurrency fix do not stay fixed: two of the three
 * had already drifted back to the pre-audit read-then-write race, so a producer
 * duplicating an estimate while the intake bridge generated one could get a
 * duplicate number (P2002 -> 500) or a silently skipped one.
 *
 * All three now call this function, from inside the same transaction that
 * inserts the row. That is the whole contract: the lock is transaction-scoped,
 * so it is only meaningful while the insert is still uncommitted.
 *
 * The reading and the locking both moved to lib/sequence-number.ts, which the
 * PO and change-order allocators also call. Two bugs the hand-copied estimate
 * allocators shared (the lexical string sort that breaks past 999, and the
 * malformed row that minted "EST-2026-NaN") are explained there, at the code
 * that fixes them.
 *
 * What stays here is what is specific to estimates: the TenantConfig prefix,
 * the padding, and the lock key. That key is per tenant AND per prefix. Keying
 * on the prefix alone (what the surviving copy did) serialized every tenant on
 * the default "EST" prefix against every other tenant, which is a
 * shared-throughput bottleneck across a tenancy boundary.
 */
import {
  highestAllocatedSequenceNumber,
  takeAdvisoryTransactionLock,
  type PrismaTransactionClient,
} from "@/lib/sequence-number";

/** The transaction client `prisma.$transaction(async (tx) => ...)` hands out. */
export type EstimateNumberTx = PrismaTransactionClient;

/** Digits the sequence number is padded to. `EST-2026-007`. */
export const ESTIMATE_NUMBER_PAD = 3;

/**
 * The tenant's configured document prefix plus the year: `NFP-2026-`.
 *
 * PE seam (C8): the prefix is TenantConfig DATA, never a literal. The donor
 * hard-codes its own company's prefix; a multi-tenant twin cannot.
 */
export async function resolveEstimateNumberPrefix(
  tx: EstimateNumberTx,
  now: Date = new Date(),
): Promise<string> {
  const configured =
    (await tx.tenantConfig.findFirst({ select: { documentNumberPrefix: true } }))
      ?.documentNumberPrefix ?? "EST";
  return `${configured}-${now.getFullYear()}-`;
}

/**
 * Highest sequence number already allocated under `prefix`, or 0.
 *
 * The shared reader (lib/sequence-number.ts). It reads every number in the
 * prefix namespace rather than ordering and taking one: the set is bounded by
 * construction (one tenant, one year), and the alternative is an ordering that
 * is either lexically wrong or dependent on `createdAt` ties between rows a
 * bulk import wrote in the same transaction. Numeric max over the actual
 * suffixes has neither failure mode.
 */
const highestAllocated = highestAllocatedSequenceNumber;

/**
 * Allocate the next estimate number for `tenantId`, holding a transaction-
 * scoped advisory lock for the read-modify-write.
 *
 * MUST be called from inside the transaction that creates the Estimate.
 * `pg_advisory_xact_lock` releases on commit OR rollback, so a caller that
 * allocates in one transaction and inserts in another has no lock at the moment
 * that matters and is back to the race this function exists to close.
 */
export async function generateEstimateNumberInTx(
  tx: EstimateNumberTx,
  tenantId: string,
  now: Date = new Date(),
): Promise<string> {
  const prefix = await resolveEstimateNumberPrefix(tx, now);

  // Serialize every allocator for this tenant+year. Held until the surrounding
  // transaction ends; no cleanup path to forget.
  await takeAdvisoryTransactionLock(
    tx,
    `estimate_number:${tenantId}:${prefix}`,
  );

  // Tenant-scoped by the Prisma extension (lib/tenant-scope.ts), same as every
  // other read on `tx`.
  const existing = await tx.estimate.findMany({
    where: { estimateNumber: { startsWith: prefix } },
    select: { estimateNumber: true },
  });

  const next = highestAllocated(
    existing.map((row) => row.estimateNumber),
    prefix,
  ) + 1;

  return `${prefix}${String(next).padStart(ESTIMATE_NUMBER_PAD, "0")}`;
}

/**
 * Exported for the allocator's own unit tests. The ordering and NaN bugs are
 * pure functions of the number set, so they are provable without a database:
 * once here, and canonically in tests/platform/sequence-number.test.ts. The
 * concurrency half is not, and is proved against a real Postgres in
 * tests/platform/estimate-number-concurrency.integration.test.ts.
 */
export const __testables = { highestAllocated };
