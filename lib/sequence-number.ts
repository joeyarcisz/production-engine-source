/**
 * The high-water reader and the numbering lock, once.
 *
 * PE mints three kinds of document number: estimates (lib/estimate-number.ts),
 * purchase orders (lib/po-number.ts), change orders (lib/change-orders.ts),
 * and each carried its own copy of the same two pieces: a numeric-max read over
 * the existing suffixes, and an inline `pg_advisory_xact_lock` around the
 * read-modify-write.
 *
 * That is the failure the 2026-05-18 P1-9 audit already found once. Three
 * estimate allocators had been hand-copied from each other, the lock was added
 * to one of them, and the other two silently kept the read-then-write race.
 * lib/estimate-number.ts still says so in its own header, and the copies had in
 * fact already started to drift again: its reader has no `startsWith` guard,
 * while the two written after it do. Nothing broke, because its query
 * pre-filters on the prefix, which is exactly how a difference between copies
 * lives long enough to matter.
 *
 * So the reader and the lock live here, and the allocators keep only what
 * genuinely differs between them: their prefix, their padding, their lock key,
 * and the table they read.
 *
 * The lock then outgrew numbering. lib/client-invoice-payment.ts serializes its
 * payment writes with the same statement, for idempotency rather than for a
 * sequence, so the primitive is named for what it is and not for its first
 * caller.
 *
 * This module is the only place in the codebase that issues the advisory lock
 * SQL. tests/platform/sequence-number.test.ts owns the proof.
 */
import type { prisma } from "@/lib/prisma";

/** The transaction client `prisma.$transaction(async (tx) => ...)` hands out. */
export type PrismaTransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

/**
 * Highest sequence number already allocated under `prefix`, or 0.
 *
 * Reads every number in the namespace and takes the numeric maximum, rather
 * than ordering and taking one row. Two bugs are why.
 *
 * 1. LEXICAL ORDERING. `orderBy: { number: "desc" }` on a String column is a
 *    STRING sort, so "CO-999" sorts above "CO-1000" and "PO-99999" above
 *    "PO-100000". Past that boundary the allocator reads the old value as the
 *    latest forever: every create computes the same next number, that number
 *    already exists, and every insert after the first collides on the unique
 *    index. Numbering stops working for that tenant or project permanently.
 *    Three-digit padding puts the boundary at the 1000th document, which is
 *    reachable, not theoretical. A numeric maximum has no ordering assumption
 *    to get wrong.
 *
 * 2. NaN NUMBERS. `parseInt("EST-2026-DRAFT".replace(prefix, ""), 10)` is NaN,
 *    `NaN + 1` is NaN, and `String(NaN).padStart(3, "0")` is the string "NaN".
 *    One imported or hand-edited row with a non-numeric suffix and the
 *    allocator mints "EST-2026-NaN", then keeps minting it until the unique
 *    constraint starts throwing. A suffix that is not all digits cannot
 *    participate in a numeric sequence, so it gets no vote in what the next
 *    number is, in either direction.
 *
 * A number that does not carry `prefix` is skipped for the same reason: a
 * change-order number that ended up in a PO column, or a row left behind by a
 * tenant that renumbered, must not drag this sequence with it.
 */
export function highestAllocatedSequenceNumber(
  numbers: readonly (string | null)[],
  prefix: string,
): number {
  let highest = 0;
  for (const number of numbers) {
    if (!number || !number.startsWith(prefix)) continue;
    const suffix = number.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    const value = Number(suffix);
    if (Number.isSafeInteger(value) && value > highest) highest = value;
  }
  return highest;
}

/**
 * Serialize every writer sharing `key` for the rest of this transaction.
 *
 * The general transaction-scoped advisory lock primitive. Document numbering
 * uses it (estimates, purchase orders, change orders, client invoices), and so
 * does any other write that has to be serialized on a key: client invoice
 * payments take it twice, on the idempotency key and on the invoice.
 *
 * MUST be called from inside the transaction that performs the write.
 * `pg_advisory_xact_lock` releases on commit OR rollback, so a caller that
 * locks in one transaction and writes in another holds nothing at the only
 * moment that matters and is back to the read-then-write race. There is no
 * release path to forget, which is the reason this lock and not an application
 * one.
 *
 * The key is the caller's: it belongs with the unique index or the row it is
 * protecting, so each caller builds its own and keeps it next to the query it
 * guards.
 */
export async function takeAdvisoryTransactionLock(
  tx: PrismaTransactionClient,
  key: string,
): Promise<void> {
  await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, key);
}
