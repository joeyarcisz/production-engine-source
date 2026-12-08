import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { computeEFC } from "@/lib/efc";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;
  try {
    const result = await computeEFC(projectId);
    if (new URL(request.url).searchParams.get("persist") === "1") {
      await prisma.eFCSnapshot.create({
        data: {
          tenantId: auth.tenantId,
          projectId,
          capturedByUserId: auth.id,
          payload: result as unknown as Prisma.InputJsonValue,
          payloadVersion: 1,
        },
      });
    }
    return NextResponse.json(result);
  } catch (error) {
    logError({ route: "GET /api/finance/[projectId]/efc" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
