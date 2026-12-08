/**
 * The sweep that closes an offer the workspace already stopped honouring.
 *
 * `Estimate.validUntil` is a promise printed on the estimate itself: the
 * builder writes "This estimate is valid until August 15" and the client portal
 * repeats it. The CLIENT side of that promise was already kept. `isExpired` in
 * lib/estimate-response.ts refuses an approval past the day, and the public
 * view renders the offer as closed.
 *
 * The PRODUCER side was not. Nothing in the product ever wrote
 * `EstimateStatus.EXPIRED`, so a lapsed estimate kept its blue "Sent" pill,
 * stayed in the Sent filter, and kept counting toward the Pipeline total on
 * /app/estimates, which the header labels as work that can still close. It
 * cannot: the client's own door is shut. The producer read a number that
 * included offers nobody could accept, and could not tell a dead estimate from
 * one still under consideration.
 *
 * ── The statuses come from the client's own definition ──
 * OPEN_OFFER_STATUSES is what lib/estimate-response.ts treats as an open offer.
 * Reusing it here is the point: the two sides of the same question cannot drift
 * into disagreeing about which estimates are live.
 *
 * ── A DAY, NOT AN INSTANT ──
 * `validUntil` is a date-only column stored at midnight UTC, and the comparison
 * belongs in the WORKSPACE's zone. `WHERE validUntil < now()` would expire an
 * estimate at the start of its own last day for every tenant west of UTC, which
 * is the exact bug lib/estimate-shoot-window.ts was written to fix on the client
 * side. So the query narrows and `isEstimateDateOnlyExpired` decides, once per
 * row, with that workspace's own zone.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(). The route passes the real
 * clock; tests pass a fixed instant, which is the only way to assert a day
 * boundary without a test that changes meaning at midnight. Same rule as
 * lib/pre-pro/expire-lapsed-holds.ts.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One workspace that throws is
 * caught, counted and logged; the sweep continues.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { isEstimateDateOnlyExpired } from "@/lib/estimate-shoot-window";
import { OPEN_OFFER_STATUSES } from "@/lib/scenario-options";

export interface ExpireEstimatesSweepResult {
  tenants: number;
  expired: number;
  failed: number;
}

/**
 * How far past `now` a stored midnight-UTC day may still sit and be expired in
 * SOME zone. One day covers every offset on earth, so this narrows the read
 * without ever excluding a row the day comparison would have caught.
 */
const ZONE_SLACK_MS = 24 * 60 * 60 * 1000;

/** Expire every lapsed open offer, in every workspace. */
export async function runExpireLapsedEstimatesSweep(
  now: Date,
): Promise<ExpireEstimatesSweepResult> {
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
      expired += await withTenant({ tenantId: tenant.id, writable: true }, () =>
        expireForCurrentTenant(now),
      );
    } catch (error) {
      failed++;
      logError({ route: "cron/expire-estimates", tenantId: tenant.id }, error);
    }
  }

  return { tenants: tenants.length, expired, failed };
}

/** The per-workspace half. Assumes an ambient writable tenant scope. */
async function expireForCurrentTenant(now: Date): Promise<number> {
  const [config, candidates] = await Promise.all([
    prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
    prisma.estimate.findMany({
      where: {
        status: { in: [...OPEN_OFFER_STATUSES] },
        validUntil: { not: null, lt: new Date(now.getTime() + ZONE_SLACK_MS) },
      },
      select: {
        id: true,
        estimateNumber: true,
        validUntil: true,
        opportunityId: true,
      },
    }),
  ]);
  if (candidates.length === 0) return 0;

  // The day comparison, in the workspace's own zone. A missing config falls
  // back to UTC inside the helper, which errs late by hours rather than early
  // by a day.
  const timeZone = config?.ianaTimezone;
  const lapsed = candidates.filter((estimate) =>
    isEstimateDateOnlyExpired(estimate.validUntil, { now, timeZone }),
  );
  if (lapsed.length === 0) return 0;

  // The status change is what the sweep is for, so it lands first and in one
  // write. Everything after is courtesy: a failed activity line must not cost
  // a workspace an honest pipeline number.
  await prisma.estimate.updateMany({
    where: { id: { in: lapsed.map((estimate) => estimate.id) } },
    data: { status: "EXPIRED" },
  });

  for (const estimate of lapsed) {
    try {
      await logActivity({
        type: "updated",
        description: `Estimate expired: ${estimate.estimateNumber} passed its valid-until date`,
        opportunityId: estimate.opportunityId ?? undefined,
        metadata: {
          action: "estimate_expired",
          estimateId: estimate.id,
          validUntil: estimate.validUntil?.toISOString() ?? null,
        },
      });
    } catch (actErr) {
      logError({ route: "cron/expire-estimates (activity)" }, actErr);
    }
  }

  return lapsed.length;
}
