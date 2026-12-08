import type { PlanTierKey } from "@prisma/client";
import { findMembershipTenantIds } from "@/lib/auth-login";
import { prisma } from "@/lib/prisma";

export type PaidOnboardingPlan = "studio" | "company";

const ONBOARDING_PLAN_TIER: Record<PaidOnboardingPlan, PlanTierKey> = {
  studio: "PRODUCTION",
  company: "AGENCY",
};

/**
 * Resolve a paid onboarding request without asking the customer to sign in.
 *
 * The submitted email must already be a native Production Engine user with an
 * active membership in an active workspace on the matching paid tier. The
 * lookup reuses the quarantined login-time membership resolver instead of
 * adding another unscoped tenancy escape hatch.
 */
export async function paidOnboardingWorkspace({
  email,
  plan,
}: {
  email: string;
  plan: PaidOnboardingPlan;
}): Promise<{ id: string; name: string } | null> {
  const user = await prisma.authUser.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true },
  });
  if (!user) return null;

  const tenantIds = await findMembershipTenantIds(user.id);
  if (tenantIds.length === 0) return null;

  return prisma.tenant.findFirst({
    where: {
      id: { in: tenantIds },
      status: "ACTIVE",
      planTier: ONBOARDING_PLAN_TIER[plan],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
}

export function paidOnboardingTier(plan: PaidOnboardingPlan): PlanTierKey {
  return ONBOARDING_PLAN_TIER[plan];
}
