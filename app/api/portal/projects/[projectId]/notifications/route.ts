import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { projectId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const [unreadCount, recent] = await Promise.all([
      prisma.portalNotification.count({
        where: { projectId, forAdmin: false, read: false },
      }),
      prisma.portalNotification.findMany({
        where: { projectId, forAdmin: false },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
    ]);

    return NextResponse.json({ unreadCount, recent });
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]/notifications" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { projectId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await prisma.portalNotification.updateMany({
      where: { projectId, forAdmin: false, read: false },
      data: { read: true },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "PATCH /api/portal/projects/[projectId]/notifications" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
export const PATCH = withPortalRoute(PATCH_inner);
