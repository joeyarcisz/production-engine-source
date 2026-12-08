import { withPortalRoute } from "@/lib/portal-route";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";

async function GET_inner(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;

    // Auth gate: the requesting client must have a session AND access to
    // the project that owns the deliverable. Previously the route relied
    // only on token-knowledge plus deliverable status, which let any
    // logged-in client (or anyone guessing a cuid token) enumerate
    // approved deliverables across the platform.
    const session = await getClientSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const file = await prisma.downloadableFile.findFirst({
      where: { downloadToken: token },
      include: {
        deliverable: { select: { status: true, projectId: true } },
      },
    });

    if (!file) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    if (!(await hasProjectAccess(file.deliverable.projectId))) {
      // 404 (not 403) so token-holders without project access cannot
      // distinguish "token exists but not yours" from "token does not
      // exist." Removes the enumeration oracle.
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    if (
      file.deliverable.status !== "APPROVED" &&
      file.deliverable.status !== "DELIVERED"
    ) {
      return NextResponse.json(
        { error: "File not available for download" },
        { status: 403 }
      );
    }

    // SEC P2-11: do NOT return the raw blobUrl. Public-forever URLs
    // (even the access: "public" legacy ones, and especially the new
    // private ones) bypass auth once leaked. Callers download via
    // /api/portal/download/[token]/file, which re-checks auth, project
    // access, and deliverable status on every fetch.
    return NextResponse.json({
      fileName: file.fileName,
      fileSize: file.fileSize,
      fileType: file.fileType,
      downloadUrl: `/api/portal/download/${token}/file`,
      formatLabel: file.formatLabel,
    });
  } catch (error) {
    logError({ route: "GET /api/portal/download/[token]" }, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 }
    );
  }
}

export const GET = withPortalRoute(GET_inner);
