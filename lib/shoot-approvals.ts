import type { SetIssueSeverity } from "@prisma/client";
import type { prisma } from "@/lib/prisma";

/**
 * The two shoot-day states a producer could enter and never leave.
 *
 * 1. A safety-critical SetIssue creates an ApprovalHold. Nothing in the tree
 *    wrote `ApprovalHold.resolvedAt`, so the hold, and the "Safety holds" tile
 *    it feeds on the shoot cockpit, were permanent.
 * 2. `HotCostEntry.approved` had no caller that could flip it, so every hot
 *    cost read "Pending" for the life of the project.
 *
 * The decision half lives here as a pure function so every transition is
 * testable without a database, and the write half is a compare-and-set so two
 * producers approving the same cost at once get a conflict instead of a
 * silent last-writer-wins overwrite of `approvedByUserId`.
 *
 * Ported from GLM Admin donor commits b836c292 and 2358a9a0
 * ("fix(shoot): let a producer clear a safety hold and approve a hot cost",
 * "fix(shoot): hand the wrap lock to the two new DPR controls").
 */

export type ApprovalHoldPlan =
  /** Nothing to do: no hold exists and none is called for. */
  | { kind: "none" }
  /** Severity was elevated to safety_critical: open a hold. A PATCH that
   *  elevates and resolves in the same call gets a hold born already cleared. */
  | { kind: "create"; resolvedAt: Date | null }
  /** The issue already owns a hold and resolvedAt moved: mirror it. */
  | { kind: "update"; holdId: string; resolvedAt: Date | null };

export interface ApprovalHoldSyncInput {
  existingSeverity: SetIssueSeverity;
  existingHoldId: string | null;
  /** Severity in the PATCH body, or undefined when untouched. */
  nextSeverity?: SetIssueSeverity;
  /** resolvedAt in the PATCH body. `undefined` means the field was untouched;
   *  `null` means reopen; a Date means resolve. */
  resolvedAt?: Date | null;
}

export function planApprovalHoldSync(
  input: ApprovalHoldSyncInput,
): ApprovalHoldPlan {
  const elevates =
    input.nextSeverity === "safety_critical" &&
    input.existingSeverity !== "safety_critical" &&
    input.existingHoldId === null;

  if (elevates) {
    // `resolvedAt: undefined` (untouched) opens the hold, same as an explicit
    // null. Only an actual resolve date closes it on creation.
    return { kind: "create", resolvedAt: input.resolvedAt ?? null };
  }

  // An edit that does not touch resolvedAt leaves the hold exactly as it is.
  if (input.resolvedAt === undefined) return { kind: "none" };
  if (input.existingHoldId === null) return { kind: "none" };

  return {
    kind: "update",
    holdId: input.existingHoldId,
    resolvedAt: input.resolvedAt,
  };
}

/** Raised when a hot cost approval loses a race to a concurrent approver. */
export class HotCostApprovalConflictError extends Error {
  readonly httpStatus = 409;
  constructor() {
    super(
      "This hot cost was already updated by someone else. Refresh to see who approved it.",
    );
    this.name = "HotCostApprovalConflictError";
  }
}

/** Same shape as lib/commitment-ledger.ts: the scoped client or a `tx` from it. */
type HotCostWriter = Pick<typeof prisma, "hotCostEntry">;

/**
 * Compare-and-set on the approval flag.
 *
 * `updateMany` is deliberate on both counts: it carries the `approved: from`
 * guard in the WHERE clause, and `lib/tenant-scope.ts` AND-s a `tenantId`
 * filter onto updateMany (a bare-id `update` is unique-guarded instead). The
 * losing racer changes zero rows and gets a 409 rather than quietly stamping
 * its own user id over the producer who actually approved the cost.
 */
export async function flipHotCostApproval(
  client: HotCostWriter,
  input: { id: string; from: boolean; to: boolean; userId: string },
): Promise<void> {
  const result = await client.hotCostEntry.updateMany({
    where: { id: input.id, approved: input.from },
    data: input.to
      ? { approved: true, approvedAt: new Date(), approvedByUserId: input.userId }
      : { approved: false, approvedAt: null, approvedByUserId: null },
  });
  if (result.count === 0) throw new HotCostApprovalConflictError();
}
