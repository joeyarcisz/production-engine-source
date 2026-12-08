import { Prisma, type PlanTierKey, type ProjectStatus } from "@prisma/client";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import { prisma } from "@/lib/prisma";
import { PlanLimitError } from "./plan-tiers";
import { isFoundingTenant, UNLIMITED_SEAT_LIMIT } from "./founding";
import { PLAN_CATALOG } from "./catalog";

type CapacityClient = Pick<
  Prisma.TransactionClient,
  "tenant" | "planTier" | "membership" | "membershipInvite" | "project"
>;

const INACTIVE_PROJECT_STATUSES: ProjectStatus[] = [
  "COMPLETE",
  "ARCHIVED",
  "closed",
  "archived",
];

/* One definition of "live" for the count, the create paths and the two paths
   that make a closed or deleted job live again. */
export function isLiveProjectStatus(status: string): boolean {
  return !(INACTIVE_PROJECT_STATUSES as string[]).includes(status);
}

function capacityClient(client?: unknown): CapacityClient {
  if (client) return client as CapacityClient;
  return prisma as unknown as CapacityClient;
}

export interface SeatCapacity {
  active: number;
  pending: number;
  used: number;
  included: number;
  extra: number;
  limit: number;
  planTier: PlanTierKey;
  /* The tier's customer-facing name, which is NOT its key title-cased: the
     STUDIO key is the plan named Producer, and Studio is the name of the
     larger PRODUCTION tier. Deriving one from the other renamed every
     workspace onto a plan it was not on. */
  planName: string;
}

export async function seatCapacity(
  tenantId: string,
  options: { client?: unknown; excludeInviteId?: string } = {},
): Promise<SeatCapacity> {
  const client = capacityClient(options.client);
  const tenant = await client.tenant.findUnique({
    where: { id: tenantId },
    select: { planTier: true, extraSeatCount: true, status: true, createdAt: true, trialEndsAt: true },
  });
  if (!tenant) throw new PlanLimitError("Workspace billing account not found.");
  const tier = await client.planTier.findUnique({
    where: { key: tenant.planTier },
    select: { seatLimit: true, name: true },
  });
  const now = new Date();
  const [active, pending] = await Promise.all([
    client.membership.count({
      where: { tenantId, status: "ACTIVE", billable: true },
    }),
    client.membershipInvite.count({
      where: {
        tenantId,
        ...(options.excludeInviteId ? { id: { not: options.excludeInviteId } } : {}),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    }),
  ]);
  // A plan with no row reads its seats from the catalog (see below).
  const included = tier?.seatLimit ?? PLAN_CATALOG[tenant.planTier].includedSeats;
  const extra = Math.max(0, tenant.extraSeatCount);
  // Founding 100: operators are unlimited while the founding trial runs.
  const foundingTrial =
    tenant.status === "TRIALING" && (await isFoundingTenant(tenant));
  return {
    active,
    pending,
    used: active + pending,
    included,
    extra,
    limit: foundingTrial ? UNLIMITED_SEAT_LIMIT : included + extra,
    planTier: tenant.planTier,
    planName: tier?.name ?? PLAN_CATALOG[tenant.planTier].name,
  };
}

export async function assertSeatAvailableForWorkspace(
  tenantId: string,
  options: { client?: unknown; excludeInviteId?: string } = {},
): Promise<SeatCapacity> {
  const capacity = await seatCapacity(tenantId, options);
  if (capacity.used >= capacity.limit) {
    throw new PlanLimitError(
      `Workspace operator limit reached (${capacity.limit}). Add an operator seat or change plans.`,
    );
  }
  return capacity;
}

/** Live jobs as the plan limit counts them. The billing portal's plan fit reads the same count. */
export async function countLiveProjects(tenantId: string, rawClient?: unknown): Promise<number> {
  const client = capacityClient(rawClient);
  return client.project.count({
    where: {
      tenantId,
      deletedAt: null,
      status: { notIn: INACTIVE_PROJECT_STATUSES },
      /* The guided example is seeded into every new workspace as a
         `pre_production` project, which is not one of the inactive statuses
         above, so it was spending one of the productions the plan sells: a
         Producer workspace paid for five and could open four until it deleted
         a demo it never created. Worse, this same check runs inside the client
         approval transaction (lib/estimate-response.ts), so the slot the demo
         held could be the one that stopped a client's approval from becoming a
         project.

         Every other count a customer could compare this against already drops
         guided-example rows: lib/onboarding.ts and lib/platform/metrics.ts
         both do. This one did not. A real row's `@default(cuid())` cannot
         produce the prefix (lib/example-project.ts), so the filter cannot
         exclude anything a producer actually made. */
      id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
    },
  });
}

export async function assertActiveProjectAvailable(
  tenantId: string,
  rawClient?: unknown,
): Promise<void> {
  const client = capacityClient(rawClient);
  const tenant = await client.tenant.findUnique({
    where: { id: tenantId },
    select: { planTier: true },
  });
  if (!tenant) throw new PlanLimitError("Workspace billing account not found.");
  const row = await client.planTier.findUnique({
    where: { key: tenant.planTier },
    select: { name: true, activeProjectLimit: true },
  });
  /* A plan with no row takes its limit from the catalog, never "unlimited".
     Plan rows reach a database through the hand-run seed, so a missing row
     used to hand that plan unlimited live productions; on Free that is the one
     limit standing between a workspace that pays nothing and an open-ended
     hosting bill. */
  const tier = row ?? PLAN_CATALOG[tenant.planTier];
  if (tier.activeProjectLimit == null) return;
  const active = await countLiveProjects(tenantId, client);
  if (active >= tier.activeProjectLimit) {
    throw new PlanLimitError(
      `${tier.name} supports ${tier.activeProjectLimit} active productions. Close one or change plans.`,
    );
  }
}

/* A job that is closed or deleted holds no slot, so making it live again
   spends one. Creating a job checks the limit; reopening a closed job
   (status PATCH) or restoring a deleted one did not, so close, create, reopen
   walked a Free workspace past its limit without bound. Live-to-live changes,
   moves to inactive and guided-example rows never check. */
export async function assertProjectMayGoLive(
  tenantId: string,
  project: { id: string; status: string; deletedAt: Date | null },
  next: { status?: string; restore?: boolean },
  rawClient?: unknown,
): Promise<void> {
  if (project.id.startsWith(EXAMPLE_ID_PREFIX)) return;
  const wasLive = project.deletedAt == null && isLiveProjectStatus(project.status);
  const willBeLive =
    (next.restore ? true : project.deletedAt == null) &&
    isLiveProjectStatus(next.status ?? project.status);
  if (wasLive || !willBeLive) return;
  await assertActiveProjectAvailable(tenantId, rawClient);
}
