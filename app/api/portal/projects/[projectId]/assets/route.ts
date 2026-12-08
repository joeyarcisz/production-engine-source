import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { CLIENT_STAGES } from "@/lib/portal-types";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;

    const session = await getClientSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const assets = await prisma.portalAsset.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });

    const grouped: Record<string, typeof assets> = {};
    for (const stage of CLIENT_STAGES) {
      grouped[stage.key] = [];
    }
    for (const asset of assets) {
      if (grouped[asset.stage]) {
        grouped[asset.stage].push(asset);
      }
    }

    return NextResponse.json({ assets: grouped });
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]/assets" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
