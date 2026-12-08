import { withPortalRoute } from "@/lib/portal-route";
import { NextRequest, NextResponse } from "next/server";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { projectId } = await params;

    const access = await hasProjectAccess(projectId);
    if (!access) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const deliverables = await prisma.deliverable.findMany({
      where: { projectId, clientVisible: true },
      include: {
        downloadableFiles: { orderBy: { sortOrder: "asc" } },
        _count: { select: { versions: true } },
      },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(deliverables);
  } catch (error) {
    logError({ route: "GET /api/portal/screening" }, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 }
    );
  }
}

export const GET = withPortalRoute(GET_inner);
