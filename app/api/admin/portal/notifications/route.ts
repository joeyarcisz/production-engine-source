import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner() {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const [unreadCount, recent] = await Promise.all([
    prisma.portalNotification.count({ where: { forAdmin: true, read: false } }),
    prisma.portalNotification.findMany({
      where: { forAdmin: true },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { project: { select: { name: true } } },
    }),
  ]);
  return NextResponse.json({ unreadCount, recent });
}

async function PATCH_inner() {
  const denied = await authorizeRequest();
  if (denied) return denied;
  await prisma.portalNotification.updateMany({
    where: { forAdmin: true, read: false },
    data: { read: true },
  });
  return NextResponse.json({ success: true });
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
