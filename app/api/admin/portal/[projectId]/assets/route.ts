import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { CLIENT_STAGES } from "@/lib/portal-types";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId } = await params;

    const assets = await prisma.portalAsset.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });

    const byStage: Record<string, typeof assets> = {};
    for (const stage of CLIENT_STAGES) {
      byStage[stage.key] = assets.filter((a) => a.stage === stage.key);
    }

    return NextResponse.json(byStage);
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/assets" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
