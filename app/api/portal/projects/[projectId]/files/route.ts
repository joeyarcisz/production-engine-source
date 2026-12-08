import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { isInternalProjectFile } from "@/lib/project-file-visibility";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const session = await getClientSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await params;
  if (!(await hasProjectAccess(projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const files = await prisma.projectFile.findMany({
      where: { projectId },
      orderBy: [{ category: "asc" }, { createdAt: "desc" }],
    });
    return NextResponse.json(files.filter((file) => !isInternalProjectFile(file)));
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]/files" }, error);
    return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
