/**
 * The nightly sweep that fires rights-window expiration alerts.
 *
 * Opening a rights window writes three ExpirationEvent rows, at 60, 30 and 7
 * days before the window ends, each with `firedAt: null`. Nothing in the
 * product ever stamped `firedAt`, so every alert stayed pending forever and
 * the rights pages gated their "Action needed" badge and their acknowledge
 * control on exactly that column. A workspace could run a campaign straight
 * past the end of its licence and never be told.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(). The route passes the real
 * clock; tests pass a fixed instant, which is the only way to assert the
 * boundary without writing a test that changes meaning at midnight. Same rule
 * as lib/billing/trial-expiry-sweep.ts.
 *
 * WHY THE WORK IS PER TENANT
 * ExpirationEvent is a [SCOPED] model, so a cross-tenant `updateMany` would
 * need the unscoped client and lose the guard that makes the scoping
 * extension worth having. The candidate set is small (three rows per rights
 * window), so a loop costs a handful of queries a night.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One workspace that throws is
 * caught, counted and logged; the sweep continues. A sweep that aborted on the
 * first bad row would leave every later workspace unwarned, which is the
 * defect this exists to fix.
 *
 * Firing is a NOTIFICATION, not the source of truth. Both rights pages derive
 * due-ness from lib/rights-expiration so they stay honest in a workspace whose
 * cron has never run. What `firedAt` adds is the moment the alert was raised
 * and the activity-feed entry that carries it.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { isExpirationDue } from "@/lib/rights-expiration";

export interface RightsLookaheadSweepResult {
  tenants: number;
  fired: number;
  failed: number;
}

/** Fire every due, unfired alert in every workspace. */
export async function runRightsLookaheadSweep(
  now: Date,
): Promise<RightsLookaheadSweepResult> {
  let fired = 0;
  let failed = 0;

  // Tenant carries no tenantId column, so it sits outside the scoping
  // extension and this cross-tenant read needs no scope.
  const tenants = await prisma.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    select: { id: true },
  });

  for (const tenant of tenants) {
    try {
      fired += await withTenant(
        { tenantId: tenant.id, writable: true },
        () => fireDueAlertsForCurrentTenant(now),
      );
    } catch (error) {
      failed++;
      logError({ route: "cron/rights-lookahead", tenantId: tenant.id }, error);
    }
  }

  return { tenants: tenants.length, fired, failed };
}

/** The per-workspace half. Assumes an ambient writable tenant scope. */
async function fireDueAlertsForCurrentTenant(now: Date): Promise<number> {
  const pending = await prisma.expirationEvent.findMany({
    where: { firedAt: null },
    select: {
      id: true,
      daysBefore: true,
      rightsWindow: {
        select: {
          id: true,
          endsAt: true,
          mediaScope: true,
          territory: true,
          projectId: true,
          project: { select: { deletedAt: true } },
        },
      },
    },
  });

  // A deleted project's rights no longer need chasing, and its alert would
  // land in a feed nobody reads. Filtered in memory because the candidate set
  // is three rows per rights window; push it into SQL if that ever changes.
  const due = pending.filter(
    (event) =>
      event.rightsWindow.project.deletedAt === null &&
      isExpirationDue(event.rightsWindow.endsAt, event.daysBefore, now),
  );
  if (due.length === 0) return 0;

  // The stamp is what the sweep is for, so it lands first and in one write.
  // Everything after this point is courtesy: a failed activity line must not
  // cost the workspace its warning.
  await prisma.expirationEvent.updateMany({
    where: { id: { in: due.map((event) => event.id) } },
    data: { firedAt: now },
  });

  for (const event of due) {
    try {
      await logActivity({
        type: "note",
        description: `Rights window expires in ${event.daysBefore} days: ${event.rightsWindow.mediaScope} (${event.rightsWindow.territory})`,
        projectId: event.rightsWindow.projectId,
        metadata: {
          action: "rights_expiration_fired",
          eventId: event.id,
          daysBefore: event.daysBefore,
          rightsWindowId: event.rightsWindow.id,
        },
      });
    } catch (actErr) {
      logError({ route: "cron/rights-lookahead (activity)" }, actErr);
    }
  }

  return due.length;
}
