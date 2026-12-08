import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";
import { isInternalProjectFile } from "@/lib/project-file-visibility";

/**
 * Portal-authenticated proxy for project file blobs.
 *
 * Project files (treatments, deal references, contracts) are stored
 * with access: "private" as of the 2026-05-19 audit. Direct blob URLs
 * no longer resolve for the public web; this route is the only way
 * for an authenticated client to view their own project files.
 *
 * Auth: client session + access to this specific project. The fileId
 * must belong to the project in the URL (defense in depth against
 * cross-project enumeration).
 */
async function GET_inner(
  request: Request,
  {
    params,
  }: { params: Promise<{ projectId: string; fileId: string }> },
) {
  const session = await getClientSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId, fileId } = await params;
  if (!(await hasProjectAccess(projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const file = await prisma.projectFile.findFirst({
      where: { id: fileId, projectId },
      select: { blobUrl: true, fileName: true, notes: true },
    });
    if (!file || isInternalProjectFile(file)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const url = new URL(request.url);
    const wantsDownload = url.searchParams.get("download") === "1";
    return streamPrivateBlob(
      file.blobUrl,
      "GET /api/portal/projects/[projectId]/files/[fileId]/content",
      wantsDownload ? { fileName: file.fileName } : {},
    );
  } catch (error) {
    logError(
      {
        route:
          "GET /api/portal/projects/[projectId]/files/[fileId]/content",
      },
      error,
    );
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}

export const GET = withPortalRoute(GET_inner);
