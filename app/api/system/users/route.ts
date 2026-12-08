import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { grantedSections, roleHoldsAllSections } from "@/lib/section-permissions";

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const memberships = await prisma.membership.findMany({
    orderBy: { createdAt: "asc" },
  });
  const identities = await prisma.authUser.findMany({
    where: { id: { in: memberships.map((row) => row.clerkUserId) } },
    select: { id: true, name: true, email: true, createdAt: true },
  });
  const byId = new Map(identities.map((identity) => [identity.id, identity]));
  const actor = memberships.find(
    (membership) => membership.clerkUserId === auth.id,
  );
  return NextResponse.json({
    actorRole: actor?.role ?? "MEMBER",
    users: memberships.map((membership) => ({
      id: membership.id,
      userId: membership.clerkUserId,
      email: membership.email,
      name: byId.get(membership.clerkUserId)?.name ?? membership.email,
      role: membership.role,
      status: membership.status,
      // What this membership can open. OWNER and ADMIN come back with every
      // section because the role holds them implicitly. The UI shows that as
      // "all sections" rather than pretending grants are what carry them.
      sections: grantedSections(membership.role, membership.permissions),
      roleHoldsAllSections: roleHoldsAllSections(membership.role),
      isCurrentUser: membership.clerkUserId === auth.id,
      createdAt: membership.createdAt,
    })),
  });
}

export const GET = withTenantRoute(GETInner);
