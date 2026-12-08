import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const memberships = await prisma.membership.findMany({
    where: { status: "ACTIVE" },
    select: { clerkUserId: true, email: true },
    orderBy: { email: "asc" },
  });
  const users = await prisma.authUser.findMany({
    where: { id: { in: memberships.map((row) => row.clerkUserId) } },
    select: { id: true, name: true, email: true },
  });
  const byId = new Map(users.map((user) => [user.id, user]));
  return NextResponse.json(
    memberships.map((membership) => {
      const user = byId.get(membership.clerkUserId);
      return {
        id: membership.clerkUserId,
        name: user?.name || membership.email,
        email: user?.email || membership.email,
      };
    }),
  );
}

export const GET = withTenantRoute(GETInner);
