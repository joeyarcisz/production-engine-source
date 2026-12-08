// Review space: stream a private version's video bytes with range support so
// the review player can seek. See lib/blob-proxy.ts (streamPrivateVideo).
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { streamPrivateVideo } from "@/lib/blob-proxy";
import { isReviewLinkContentType } from "@/lib/review-space";
import { logError } from "@/lib/logger";

const ROUTE = "GET /api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/content";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string; versionId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const adminUser = await getSessionUserFromRequest();
  if (!adminUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, versionId } = await params;

    const ownershipError = await assertProjectTenant(id, adminUser.tenantId);
    if (ownershipError) return ownershipError;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const version = await prisma.deliverableVersion.findFirst({
      where: { id: versionId, deliverableId },
      select: { blobUrl: true, fileName: true, contentType: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }
    if (isReviewLinkContentType(version.contentType)) {
      return NextResponse.json({ error: "This cut is a link, not a file." }, { status: 404 });
    }

    const url = new URL(request.url);
    const download = url.searchParams.get("download") === "1";

    return streamPrivateVideo(version.blobUrl, request, ROUTE, {
      downloadFileName: download ? version.fileName : undefined,
    });
  } catch (error) {
    logError({ route: ROUTE }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
