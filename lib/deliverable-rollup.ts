/**
 * Derive a Deliverable's status from the versions underneath it.
 *
 * `Deliverable.status` was hand-set only. Every traffic write moved the
 * VERSION forward (wip to review to finish safe to release safe to delivered)
 * and left the parent exactly where a human last typed it, so a deliverable
 * with a packaged, delivered cut under it still read NOT_STARTED on the
 * Deliverables tab.
 *
 * The quieter half of that bug: the tab treats DELIVERED and APPROVED as "this
 * due date no longer matters". A stale NOT_STARTED means an already-delivered
 * cut keeps flagging itself overdue.
 */

import type { DeliverableStatus, VersionStatus } from "@prisma/client";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { emitDeliverableStatusChanged } from "@/lib/api-v1/webhook-payloads";

/**
 * The rule, as a pure function so it can be checked without a database.
 *
 * Returns null when there are no versions: a deliverable nobody has cut yet
 * keeps whatever a human set, and the rollup never overwrites a deliberate
 * NOT_STARTED or IN_PRODUCTION with a guess.
 *
 * It also never RETURNS those three. NOT_STARTED, IN_PRODUCTION and REVISION
 * are judgements about work that has not reached the version ladder or has
 * come back from a client, and no arrangement of version statuses can tell you
 * that. This function only derives what the ladder actually knows.
 */
export function rollUpDeliverableStatus(
  versionStatuses: readonly VersionStatus[],
): DeliverableStatus | null {
  if (versionStatuses.length === 0) return null;

  // "every", not "some": one cut out the door does not mean the deliverable is
  // out the door while a sibling is still in edit.
  if (versionStatuses.every((s) => s === "delivered")) return "DELIVERED";
  if (versionStatuses.every((s) => s === "releasesafe" || s === "delivered")) {
    return "APPROVED";
  }
  if (versionStatuses.some((s) => s !== "wip")) return "IN_REVIEW";
  return "IN_EDIT";
}

/**
 * Recompute and persist one deliverable's status.
 *
 * Deliberately swallows its own errors. The rollup is a derived convenience,
 * never a reason to fail the caller's mutation: a producer who just logged a
 * delivery receipt must not see that write fail because a follow-up read did.
 * Failures are logged with the calling route so they are still visible.
 *
 * Call this INSIDE the route's tenant scope (a `withTenantRoute` body), not
 * after the response has been returned. Both reads and the write go through
 * the tenant-scoped Prisma extension, and `findFirst` rather than `findUnique`
 * keeps the bare-id lookup inside that filter.
 */
export async function syncDeliverableStatus(
  deliverableId: string | null | undefined,
  route: string,
): Promise<DeliverableStatus | null> {
  if (!deliverableId) return null;

  try {
    const versions = await prisma.versionVariant.findMany({
      where: { deliverableId },
      select: { status: true },
    });

    const next = rollUpDeliverableStatus(versions.map((v) => v.status));
    if (next === null) return null;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId },
      select: { id: true, status: true },
    });
    if (!deliverable || deliverable.status === next) return next;

    // deliverable_status_changed rides in the same transaction as the move.
    await prisma.$transaction(async (tx) => {
      await tx.deliverable.update({
        where: { id: deliverableId },
        data: { status: next },
      });
      await emitDeliverableStatusChanged(tx, deliverableId, deliverable.status, next);
    });
    return next;
  } catch (error) {
    logError({ route: `${route} (deliverable rollup)` }, error);
    return null;
  }
}
