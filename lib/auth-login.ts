/**
 * Login-time identity resolution, the ONE place native auth reads across
 * tenants, quarantined like lib/public-tokens.ts: at login there is no tenant
 * scope yet (identity precedes tenancy), so the user's Membership rows are
 * looked up by AuthUser id on the unscoped client. Nothing else may import
 * prismaUnsafe for auth; the per-request seam (lib/app-auth.ts) re-checks
 * membership inside the tenant scope on every call.
 */
import { prismaUnsafe } from "./prisma";

/** Tenant ids the user belongs to, oldest membership first. */
export async function findMembershipTenantIds(
  authUserId: string,
): Promise<string[]> {
  const memberships = await prismaUnsafe.membership.findMany({
    where: { clerkUserId: authUserId, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: { tenantId: true },
  });
  return memberships.map((m) => m.tenantId);
}

export async function findActiveWorkspaces(authUserId: string) {
  return prismaUnsafe.membership.findMany({
    where: { clerkUserId: authUserId, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: {
      tenantId: true,
      role: true,
      tenant: { select: { name: true, slug: true } },
    },
  });
}
