import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner() {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const requests = await prisma.portalTask.findMany({
    where: { assignedTo: "producer", status: { not: "done" } },
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    include: { project: { select: { name: true } } },
  });
  return NextResponse.json(requests);
}

export const GET = withTenantRoute(GET_inner);
