/**
 * Streams a review version's video to a portal client, byte-range aware so
 * the player can seek. The portal offers no download: a producer's delivery
 * files live on the portal's Files page, not here.
 */
import { NextResponse } from "next/server";
import { withPortalRoute } from "@/lib/portal-route";
import { openPortalReview, findPortalVersion } from "@/lib/portal-review";
import { streamPrivateVideo } from "@/lib/blob-proxy";
import { isReviewLinkContentType } from "@/lib/review-space";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string; versionId: string }> },
) {
  const { projectId, deliverableId, versionId } = await params;
  const gate = await openPortalReview(projectId, deliverableId);
  if (!gate.ok) return gate.response;

  const version = await findPortalVersion(deliverableId, versionId);
  if (!version) {
    return NextResponse.json({ error: "Version not found" }, { status: 404 });
  }
  if (isReviewLinkContentType(version.contentType)) {
    return NextResponse.json({ error: "This cut is a link, not a file." }, { status: 404 });
  }

  return streamPrivateVideo(
    version.blobUrl,
    request,
    "GET /api/portal/projects/[projectId]/review/[deliverableId]/versions/[versionId]/content",
  );
}

export const GET = withPortalRoute(GET_inner);
