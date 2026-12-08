import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const project = await prisma.project.findFirst({
      where: { id: projectId },
      select: { id: true, status: true, deletedAt: true },
    });

    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const deliverables = await prisma.deliverable.findMany({
      where: { projectId },
      include: {
        downloadableFiles: {
          orderBy: { sortOrder: "asc" },
          select: { id: true, formatLabel: true, fileName: true },
        },
      },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(deliverables);
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/deliverables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
