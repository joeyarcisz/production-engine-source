/**
 * The one door onto the Free plan.
 *
 * A workspace reaches Free when its trial ends or its subscription is canceled
 * (lib/billing/trial-expiry-sweep.ts, lib/billing/subscription-sync.ts,
 * lib/billing/stripe-webhook.ts). Every one of them comes through here, so the
 * two rules below hold no matter which path ran:
 *
 *  - STATUS AND PLAN MOVE TOGETHER. status FREE is set only with planTier
 *    FREE, in the same write, so a Free workspace can never keep a paid plan's
 *    live-production limit, and a paid plan's row never reads as Free.
 *
 *  - FREE HAS A FIXED NUMBER OF SPOTS. A Free workspace pays nothing, so its
 *    hosting is the one cost the owner carries without being paid. Capping how
 *    many exist at once caps that bill. When every spot is taken the workspace
 *    goes read-only instead (SUSPENDED for an ended trial, CANCELED for an
 *    ended subscription), exactly as it would have before Free existed: its
 *    work stays readable and nothing is deleted.
 *
 * The count and the write share one transaction under an advisory lock, so two
 * trials ending in the same instant cannot both take the last spot.
 *
 * A workspace newly arriving on Free starts a fresh Free period: freeSince is
 * stamped and any idle warning or release from an earlier stay is cleared
 * (lib/billing/free-idle.ts). One that is already on Free keeps its dates.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { takeAdvisoryTransactionLock } from "@/lib/sequence-number";

/** Free workspaces that may exist at once. Counted, never estimated. */
export const FREE_WORKSPACE_LIMIT = 100;

const FREE_SPOTS_LOCK = "billing:free-plan-spots";

/**
 * free: the workspace is now on Free.
 * locked: every spot was taken, so it went read-only.
 * unchanged: the row no longer matched `where` (something else changed it
 * between the caller's read and this write), so nothing was written.
 */
export type FreeLandingOutcome = "free" | "locked" | "unchanged";

export async function landOnFree(args: {
  tenantId: string;
  /** Conditions the row must still meet, re-asserted in the write itself. */
  where?: Prisma.TenantWhereInput;
  /** What the workspace becomes when every Free spot is taken. */
  overflowStatus: "SUSPENDED" | "CANCELED";
  /** Other columns to write in the same statement, whichever way it goes. */
  data?: Prisma.TenantUpdateManyMutationInput;
}): Promise<FreeLandingOutcome> {
  const { tenantId, where = {}, overflowStatus, data = {} } = args;
  return prisma.$transaction(async (tx) => {
    await takeAdvisoryTransactionLock(tx, FREE_SPOTS_LOCK);
    // Tenant has no tenantId column, so this cross-workspace count needs no
    // scope. The workspace itself is left out: one already on Free keeps its
    // spot when a later sync lands it here again.
    const taken = await tx.tenant.count({
      where: { status: "FREE", AND: [{ id: { not: tenantId } }, EXCLUDING_BASELINE_TENANT] },
    });
    const toFree = taken < FREE_WORKSPACE_LIMIT;
    const current = await tx.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
    const freshFreePeriod =
      current?.status === "FREE"
        ? {}
        : { freeSince: new Date(), freeIdleWarnedAt: null, freeReleasedAt: null };
    const write = await tx.tenant.updateMany({
      where: { ...where, id: tenantId },
      data: toFree
        ? { ...data, ...freshFreePeriod, status: "FREE", planTier: "FREE" }
        : { ...data, status: overflowStatus },
    });
    if (write.count === 0) return "unchanged";
    return toFree ? "free" : "locked";
  });
}
