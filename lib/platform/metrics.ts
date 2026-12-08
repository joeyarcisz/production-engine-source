/**
 * Cross-tenant read layer for the command center (/platform).
 *
 * Uses prismaUnsafe, the ONE sanctioned client that bypasses tenant scoping,
 * because the whole point of the owner console is to see ACROSS every
 * tenant at once. This module is allowlisted in scripts/check-tenancy.mjs;
 * nothing here is ever reachable without the platform-owner gate
 * (lib/platform/guard.ts) in front of it.
 *
 * v1 observes what our own database knows (tenants, users, estimates,
 * projects, approvals, billing). Real-time presence ("who's online now") and
 * live exception telemetry are deferred to PostHog/Sentry.
 *
 * Everything here reports CUSTOMERS, so the reserved pe_baseline tenant is
 * excluded from every read without exception. It is a reference-data fixture
 * with no membership that nobody signs in as, seeded ACTIVE on every deploy;
 * counting it overstated active tenants by one and listed it as a workspace
 * that never onboarded.
 */
import { prismaUnsafe } from "../prisma";
import { EXCLUDING_BASELINE_TENANT, EXCLUDING_BASELINE_ROWS } from "../pe-baseline";
import type { TenantStatus, PlanTierKey } from "@prisma/client";

export interface PlatformOverview {
  tenants: {
    total: number;
    active: number;
    pastDue: number;
    suspended: number;
    canceled: number;
    free: number;
  };
  users: number;
  estimates: number;
  projects: number;
  pendingApprovals: number;
}

export async function getPlatformOverview(): Promise<PlatformOverview> {
  const [byStatus, users, estimates, projects, pendingApprovals] = await Promise.all([
    prismaUnsafe.tenant.groupBy({
      by: ["status"],
      where: EXCLUDING_BASELINE_TENANT,
      _count: { _all: true },
    }),
    prismaUnsafe.membership.count({ where: EXCLUDING_BASELINE_ROWS }),
    prismaUnsafe.estimate.count({ where: EXCLUDING_BASELINE_ROWS }),
    prismaUnsafe.project.count({ where: EXCLUDING_BASELINE_ROWS }),
    prismaUnsafe.approvalToken.count({
      where: { status: "PENDING", ...EXCLUDING_BASELINE_ROWS },
    }),
  ]);

  const countFor = (status: TenantStatus) =>
    byStatus.find((r) => r.status === status)?._count._all ?? 0;

  return {
    tenants: {
      total: byStatus.reduce((sum, r) => sum + r._count._all, 0),
      active: countFor("ACTIVE"),
      pastDue: countFor("PAST_DUE"),
      suspended: countFor("SUSPENDED"),
      canceled: countFor("CANCELED"),
      free: countFor("FREE"),
    },
    users,
    estimates,
    projects,
    pendingApprovals,
  };
}

export interface TenantActivityRow {
  id: string;
  name: string;
  slug: string;
  status: TenantStatus;
  planTier: PlanTierKey;
  userCount: number;
  estimateCount: number;
  projectCount: number;
  createdAt: Date;
  lastActivityAt: Date;
}

export async function listTenantsWithActivity(): Promise<TenantActivityRow[]> {
  const tenants = await prismaUnsafe.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    orderBy: { createdAt: "desc" },
  });

  return Promise.all(
    tenants.map(async (tenant) => {
      const [userCount, estimateCount, projectCount, latestEstimate] = await Promise.all([
        prismaUnsafe.membership.count({ where: { tenantId: tenant.id } }),
        prismaUnsafe.estimate.count({ where: { tenantId: tenant.id } }),
        prismaUnsafe.project.count({ where: { tenantId: tenant.id } }),
        prismaUnsafe.estimate.findFirst({
          where: { tenantId: tenant.id },
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
      ]);
      return {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        status: tenant.status,
        planTier: tenant.planTier,
        userCount,
        estimateCount,
        projectCount,
        createdAt: tenant.createdAt,
        // Latest real work, falling back to the tenant record's own mtime.
        lastActivityAt: latestEstimate?.updatedAt ?? tenant.updatedAt,
      };
    })
  );
}

export interface HealthTenant {
  id: string;
  name: string;
  status: TenantStatus;
}

export interface HealthSignals {
  /** Billing needs attention: past-due, suspended, or canceled. */
  billingIssues: HealthTenant[];
  /** Active tenants that have generated nothing yet (onboarding not started). */
  emptyActive: HealthTenant[];
}

export async function getHealthSignals(): Promise<HealthSignals> {
  const [billing, activeTenants] = await Promise.all([
    prismaUnsafe.tenant.findMany({
      where: { status: { in: ["PAST_DUE", "SUSPENDED", "CANCELED"] }, ...EXCLUDING_BASELINE_TENANT },
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true, status: true },
    }),
    // Without the exclusion the baseline tenant lands in emptyActive on every
    // deploy: seeded ACTIVE, zero estimates forever, so it reads as a customer
    // whose onboarding stalled.
    prismaUnsafe.tenant.findMany({
      where: { status: "ACTIVE", ...EXCLUDING_BASELINE_TENANT },
      select: { id: true, name: true, status: true },
    }),
  ]);

  const emptyActive: HealthTenant[] = [];
  for (const tenant of activeTenants) {
    const estimateCount = await prismaUnsafe.estimate.count({ where: { tenantId: tenant.id } });
    if (estimateCount === 0) emptyActive.push(tenant);
  }

  return { billingIssues: billing, emptyActive };
}

export type ActivityKind = "tenant_created" | "estimate_created" | "estimate_approved";

export interface ActivityItem {
  kind: ActivityKind;
  at: Date;
  tenantName: string;
  label: string;
}

/**
 * A merged, time-descending feed of recent cross-tenant events. v1 unions new
 * tenants, new estimates, and approvals; each source is capped, then merged.
 */
export async function getRecentActivity(limit = 20): Promise<ActivityItem[]> {
  // Estimate/ApprovalToken carry tenantId but no `tenant` relation in the
  // schema, so resolve names via a lookup map rather than a relational join.
  const [tenants, estimates, approvals] = await Promise.all([
    prismaUnsafe.tenant.findMany({
      where: EXCLUDING_BASELINE_TENANT,
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { name: true, createdAt: true },
    }),
    prismaUnsafe.estimate.findMany({
      where: EXCLUDING_BASELINE_ROWS,
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { title: true, createdAt: true, tenantId: true },
    }),
    prismaUnsafe.approvalToken.findMany({
      where: { status: "APPROVED", approvedAt: { not: null }, ...EXCLUDING_BASELINE_ROWS },
      orderBy: { approvedAt: "desc" },
      take: limit,
      select: { approvedAt: true, tenantId: true },
    }),
  ]);

  const referencedIds = [
    ...new Set([...estimates.map((e) => e.tenantId), ...approvals.map((a) => a.tenantId)]),
  ];
  const nameRows = referencedIds.length
    ? await prismaUnsafe.tenant.findMany({
        where: { id: { in: referencedIds } },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(nameRows.map((t) => [t.id, t.name]));
  const nameFor = (id: string) => nameById.get(id) ?? "Unknown";

  const items: ActivityItem[] = [
    ...tenants.map((t) => ({
      kind: "tenant_created" as const,
      at: t.createdAt,
      tenantName: t.name,
      label: `New company: ${t.name}`,
    })),
    ...estimates.map((e) => ({
      kind: "estimate_created" as const,
      at: e.createdAt,
      tenantName: nameFor(e.tenantId),
      label: `Estimate created: ${e.title}`,
    })),
    ...approvals.map((a) => ({
      kind: "estimate_approved" as const,
      at: a.approvedAt as Date,
      tenantName: nameFor(a.tenantId),
      label: `Estimate approved`,
    })),
  ];

  return items.sort((x, y) => y.at.getTime() - x.at.getTime()).slice(0, limit);
}

export interface TenantDetail {
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: TenantStatus;
    planTier: PlanTierKey;
    clerkOrgId: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  members: { clerkUserId: string; email: string; role: string; createdAt: Date }[];
  recentEstimates: { id: string; title: string; status: string; updatedAt: Date }[];
  counts: { users: number; estimates: number; projects: number };
}

/**
 * Baseline-excluded like every other read here, so /platform/tenants/<baseline>
 * 404s instead of rendering a reference fixture as a customer space.
 *
 * findFirst rather than findUnique: the exclusion is a non-unique filter, which
 * findUnique's where does not accept. AND rather than a spread: both halves key
 * on `id`, so spreading would overwrite the lookup and return an arbitrary
 * tenant.
 */
export async function getTenantDetail(id: string): Promise<TenantDetail | null> {
  const tenant = await prismaUnsafe.tenant.findFirst({
    where: { AND: [{ id }, EXCLUDING_BASELINE_TENANT] },
  });
  if (!tenant) return null;

  const [members, recentEstimates, users, estimates, projects] = await Promise.all([
    prismaUnsafe.membership.findMany({ where: { tenantId: id }, orderBy: { createdAt: "asc" } }),
    prismaUnsafe.estimate.findMany({
      where: { tenantId: id },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    prismaUnsafe.membership.count({ where: { tenantId: id } }),
    prismaUnsafe.estimate.count({ where: { tenantId: id } }),
    prismaUnsafe.project.count({ where: { tenantId: id } }),
  ]);

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      planTier: tenant.planTier,
      clerkOrgId: tenant.clerkOrgId,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    },
    members: members.map((m) => ({
      clerkUserId: m.clerkUserId,
      email: m.email,
      role: m.role,
      createdAt: m.createdAt,
    })),
    recentEstimates: recentEstimates.map((e) => ({
      id: e.id,
      title: e.title,
      status: e.status,
      updatedAt: e.updatedAt,
    })),
    counts: { users, estimates, projects },
  };
}
