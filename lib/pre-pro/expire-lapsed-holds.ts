/**
 * The sweep that lets a hold lapse.
 *
 * `Hold.expiresAt` and `HoldStatus.EXPIRED` both exist. HoldStatusChip renders
 * "Expired" in red. Nothing in the product ever wrote that status: the only
 * two writers are the confirm and release routes, so a hold placed with an
 * expiry sat at PENDING forever and the chip's red state could never appear.
 *
 * That is not a cosmetic staleness. `/api/production/people/[id]/conflicts`
 * treats PENDING alongside CONFIRMED as a live conflict, so a location or a
 * crew member held for a job that never happened stayed blocked, months after
 * the option lapsed, with the only escape being to release each dead hold by
 * hand. A hold's whole point is that it is temporary.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(). The route passes the real
 * clock; tests pass a fixed instant, which is the only way to assert the
 * boundary without a test that changes meaning at midnight. Same rule as
 * lib/traffic/rights-lookahead-sweep.ts.
 *
 * ONLY A HOLD THAT SET AN EXPIRY. `expiresAt` is nullable, and null means the
 * producer did not put a clock on it. Expiring those on `endsAt` instead would
 * be the sweep inventing a deadline nobody agreed to, and it would silently
 * free resources somebody is still counting on.
 *
 * ONLY FROM PENDING, which is the only legal source in
 * lib/hold-status-machine.ts. A CONFIRMED hold is a commitment, not an option,
 * and it does not lapse because a date passed.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One workspace that throws is
 * caught, counted and logged; the sweep continues. Aborting on the first bad
 * row would leave every later workspace's holds stuck, which is the defect
 * this exists to fix.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";

export interface ExpireHoldsSweepResult {
  tenants: number;
  expired: number;
  failed: number;
}

/** Lapse every pending hold whose expiry has passed, in every workspace. */
export async function runExpireLapsedHoldsSweep(
  now: Date,
): Promise<ExpireHoldsSweepResult> {
  let expired = 0;
  let failed = 0;

  // Tenant carries no tenantId column, so it sits outside the scoping
  // extension and this cross-tenant read needs no scope.
  const tenants = await prisma.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    select: { id: true },
  });

  for (const tenant of tenants) {
    try {
      expired += await withTenant(
        { tenantId: tenant.id, writable: true },
        () => expireForCurrentTenant(now),
      );
    } catch (error) {
      failed++;
      logError({ route: "cron/expire-holds", tenantId: tenant.id }, error);
    }
  }

  return { tenants: tenants.length, expired, failed };
}

/** The per-workspace half. Assumes an ambient writable tenant scope. */
async function expireForCurrentTenant(now: Date): Promise<number> {
  const lapsed = await prisma.hold.findMany({
    where: {
      status: "pending",
      expiresAt: { not: null, lt: now },
    },
    select: {
      id: true,
      projectId: true,
      resourceType: true,
      expiresAt: true,
    },
  });
  if (lapsed.length === 0) return 0;

  // The status change is what the sweep is for, so it lands first and in one
  // write. Everything after is courtesy: a failed activity line must not cost
  // a workspace its released resource.
  await prisma.hold.updateMany({
    where: { id: { in: lapsed.map((hold) => hold.id) } },
    data: { status: "released" },
  });

  for (const hold of lapsed) {
    try {
      await logActivity({
        type: "updated",
        description: `Hold expired: ${hold.resourceType.toLowerCase()} option lapsed`,
        projectId: hold.projectId ?? undefined,
        metadata: {
          action: "hold_expired",
          holdId: hold.id,
          expiresAt: hold.expiresAt?.toISOString() ?? null,
        },
      });
    } catch (actErr) {
      logError({ route: "cron/expire-holds (activity)" }, actErr);
    }
  }

  return lapsed.length;
}
