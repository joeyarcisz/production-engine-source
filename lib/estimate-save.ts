/**
 * Optimistic concurrency for the whole-estimate save.
 *
 * PUT /api/estimates/[id] is a full-document write: the builder loads every
 * field and every line item into local state and sends the lot back, and the
 * bulk sync treats "not in my payload" as "deleted". Two producers with the
 * same estimate open therefore do not merge: the second save overwrites the
 * first's metadata AND deletes the line items they added, and neither producer
 * is told anything. The first one finds their work gone on the next load.
 *
 * So the builder sends the `updatedAt` it loaded and the write becomes a
 * compare-and-set on that value. Same shape as the workspace-settings save
 * (lib/workspace-settings-persistence.ts): an ISO timestamp in, a refusal out
 * when the row has moved. `updatedAt` is the token rather than a new column
 * because Prisma already maintains it on every write to the row, including the
 * totals recompute at the end of the same transaction.
 *
 * This lives in lib/ rather than in the route so the guarantee can be proved
 * under real parallel transactions: the route body needs Next's request
 * context for `cookies()` and cannot be called directly from a test. See
 * tests/platform/estimate-save-concurrency.integration.test.ts.
 */
import { z } from "zod";

/** Thrown inside the transaction so the failed compare-and-set rolls it back. */
export class StaleEstimateError extends Error {
  constructor() {
    super("Estimate changed since it was loaded.");
    this.name = "StaleEstimateError";
  }
}

/** Machine-readable so the builder can tell this 409 from the accepted-lock 409. */
export const STALE_ESTIMATE_CODE = "STALE_ESTIMATE";

export const STALE_ESTIMATE_MESSAGE =
  "This estimate was saved by someone else after you opened it. Your changes were not saved.";

export const STALE_ESTIMATE_RECOVERY =
  "Reload the estimate to see their version, then re-apply your changes. Reloading discards edits you have not saved.";

export const MISSING_VERSION_MESSAGE =
  "This save is missing the version it was loaded with, so it cannot be applied without risking another producer's edits.";

export const versionField = z
  .string()
  .datetime({ offset: true })
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "version must be an ISO timestamp",
  });

export type EstimateVersionDecision =
  | { kind: "ok"; expectedVersion: Date | null; contentKeys: string[] }
  | { kind: "invalid" }
  | { kind: "missing" };

/**
 * Decide what the concurrency token in a PUT body means.
 *
 * A version is REQUIRED for every save that changes something other than
 * `status`, because those are the writes that silently discard a second
 * producer's work: a metadata edit overwrites their title and notes, and a
 * `lineItems` payload deletes every row it does not name. A status-only flip
 * carries no content, so an omitted version stays allowed there, but it is
 * still enforced whenever one is sent.
 */
export function decideEstimateVersion(
  body: Record<string, unknown>,
): EstimateVersionDecision {
  const contentKeys = Object.keys(body).filter(
    (key) => key !== "status" && key !== "version",
  );
  if (body.version !== undefined) {
    const parsed = versionField.safeParse(body.version);
    if (!parsed.success) return { kind: "invalid" };
    return { kind: "ok", expectedVersion: new Date(parsed.data), contentKeys };
  }
  if (contentKeys.length > 0) return { kind: "missing" };
  return { kind: "ok", expectedVersion: null, contentKeys };
}

type EstimateUpdateClient = {
  estimate: {
    updateMany(args: {
      where: { id: string; updatedAt: Date };
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<unknown>;
  };
};

/**
 * The guard itself: claim the row at the version the caller loaded, or refuse.
 *
 * `updateMany` scoped by that version is a real compare-and-set. A second
 * writer arriving here blocks on the row's lock until the first transaction
 * commits, then re-evaluates its WHERE against the committed row, finds
 * updatedAt has moved, and matches zero rows. Crucially it aborts BEFORE the
 * caller's line-item sync runs, so it never gets to delete the rows the winner
 * just wrote. Callers must invoke this as the FIRST write in their transaction
 * for that ordering to hold.
 */
export async function claimEstimateAtVersion(
  tx: EstimateUpdateClient,
  input: { id: string; expectedVersion: Date | null; data: Record<string, unknown> },
): Promise<void> {
  if (input.expectedVersion) {
    const claimed = await tx.estimate.updateMany({
      where: { id: input.id, updatedAt: input.expectedVersion },
      data: input.data,
    });
    if (claimed.count !== 1) throw new StaleEstimateError();
    return;
  }
  await tx.estimate.update({ where: { id: input.id }, data: input.data });
}
