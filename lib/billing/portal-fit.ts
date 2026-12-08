/**
 * The billing portal configuration a workspace opens, chosen from the team it
 * has today. The rules are in lib/billing/portal-plans.ts; this file reads the
 * counts they need, the same counts Checkout and the plan limits use.
 */
import { prisma } from "@/lib/prisma";
import { PAID_PLAN_KEYS, PLAN_CATALOG, type PaidPlanKey } from "./catalog";
import { countLiveProjects } from "./capacity";
import {
  choosePortalConfiguration,
  parsePortalConfigurationMap,
  portalFloor,
  type PlanLimits,
  type PortalFitInput,
} from "./portal-plans";

async function planLimits(): Promise<Record<PaidPlanKey, PlanLimits>> {
  const rows = await prisma.planTier.findMany({
    where: { key: { in: [...PAID_PLAN_KEYS] } },
    select: { key: true, seatLimit: true, activeProjectLimit: true },
  });
  const limits = {} as Record<PaidPlanKey, PlanLimits>;
  for (const key of PAID_PLAN_KEYS) {
    // A plan with no row reads the catalog, as the seat and job limits do.
    const row = rows.find((candidate) => candidate.key === key);
    limits[key] = row
      ? { includedSeats: row.seatLimit, activeProjectLimit: row.activeProjectLimit }
      : {
          includedSeats: PLAN_CATALOG[key].includedSeats,
          activeProjectLimit: PLAN_CATALOG[key].activeProjectLimit,
        };
  }
  return limits;
}

/** Seats, extra seats and live jobs for one workspace, counted the way Checkout and the limits count them. */
export async function portalFitInput(tenantId: string): Promise<PortalFitInput> {
  const now = new Date();
  const [tenant, activeSeats, pendingInvites, liveJobs, limits] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { extraSeatCount: true } }),
    prisma.membership.count({ where: { tenantId, status: "ACTIVE", billable: true } }),
    prisma.membershipInvite.count({
      where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
    }),
    countLiveProjects(tenantId),
    planLimits(),
  ]);
  return {
    usedSeats: activeSeats + pendingInvites,
    extraSeats: Math.max(0, tenant?.extraSeatCount ?? 0),
    liveJobs,
    limits,
  };
}

/**
 * The bpc_ id to open the portal with. Until the per-floor configurations
 * exist (STRIPE_PORTAL_CONFIGURATIONS unset) this is the single configuration
 * the portal always used, so nothing changes on merge.
 */
export async function portalConfigurationFor(tenantId: string): Promise<string | undefined> {
  const map = parsePortalConfigurationMap(process.env.STRIPE_PORTAL_CONFIGURATIONS);
  if (Object.keys(map).length === 0) {
    return process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim() || undefined;
  }
  // Every workspace opens the standard configuration: the founding variant
  // offered Studio's founding price, and Studio is no longer sold.
  const floor = portalFloor(await portalFitInput(tenantId));
  return choosePortalConfiguration(map, "standard", floor);
}
