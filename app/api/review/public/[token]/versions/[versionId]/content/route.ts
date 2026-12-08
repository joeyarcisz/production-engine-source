/**
 * Streams a review version's video to a public reviewer, byte-range aware so
 * the player can seek. `?download=1` sends it as an attachment, and only when
 * the link allows downloads.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { streamPrivateVideo } from "@/lib/blob-proxy";
import { isReviewLinkContentType } from "@/lib/review-space";
import { openReviewLink } from "@/lib/review-public";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string; versionId: string }> },
) {
  const { token, versionId } = await params;
  const gate = await openReviewLink(token, request);
  if (!gate.ok) return gate.response;
  const { link } = gate;

  const url = new URL(request.url);
  const wantsDownload = url.searchParams.get("download") === "1";
  if (wantsDownload && !link.allowDownload) {
    return NextResponse.json({ error: "Downloads are not allowed on this link." }, { status: 403 });
  }

  return withTenant({ tenantId: link.tenantId }, async () => {
    const version = await prisma.deliverableVersion.findFirst({
      where: { id: versionId, deliverableId: link.deliverableId },
      select: { blobUrl: true, fileName: true, contentType: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 });
    }
    if (isReviewLinkContentType(version.contentType)) {
      return NextResponse.json({ error: "This cut is a link, not a file." }, { status: 404 });
    }
    return streamPrivateVideo(version.blobUrl, request, "GET /api/review/public/[token]/versions/[versionId]/content", {
      downloadFileName: wantsDownload ? version.fileName : undefined,
    });
  });
}
