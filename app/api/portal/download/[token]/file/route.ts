import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";

/**
 * Streams a deliverable's final file to the authenticated client.
 *
 * The legacy /api/portal/download/[token] route returned the raw
 * blobUrl in JSON, which was indefinitely shareable. This proxy route
 * keeps download access gated on the same auth + project-access +
 * deliverable-status checks, and never reveals the underlying blob URL.
 *
 * Sends Content-Disposition: attachment so the browser downloads the
 * file with the original filename, even if the blob's content-type
 * would otherwise inline (e.g. PDF).
 */
async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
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
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (!(await hasProjectAccess(file.deliverable.projectId))) {
      // 404 (not 403) so token-holders without project access cannot
      // distinguish "token exists but not yours" from "token does not
      // exist."
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (
      file.deliverable.status !== "APPROVED" &&
      file.deliverable.status !== "DELIVERED"
    ) {
      return NextResponse.json(
        { error: "File not available for download" },
        { status: 403 },
      );
    }

    return streamPrivateBlob(
      file.blobUrl,
      "GET /api/portal/download/[token]/file",
      { fileName: file.fileName },
    );
  } catch (error) {
    logError({ route: "GET /api/portal/download/[token]/file" }, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}

export const GET = withPortalRoute(GET_inner);
