// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/files/[fileId]/content/route.ts behind the
// withTenantRoute seam.
//
// INTENTIONAL_SEAM (in-app read stays session-gated): in the donor this GET is
// PUBLIC, because there the fileId cuid IS the capability and the producer
// sends that raw link to clients and vendors. This route stays session-gated
// and keeps that shape for what it is actually for: previews and downloads
// inside the app, by someone already signed in.
//
// The no-login link the donor gets from this URL is now its own surface:
// ProjectFileShare mints an unguessable token, /f/[token] resolves it through
// lib/public-tokens, and the producer can set an expiry and revoke it. A
// database id cannot do any of that, which is why the capability was moved off
// this route rather than opened up on it.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, fileId } = await params;
    const file = await prisma.projectFile.findFirst({
      where: { id: fileId, projectId: id },
      select: { blobUrl: true, fileName: true },
    });
    if (!file) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const url = new URL(request.url);
    const wantsDownload = url.searchParams.get("download") === "1";
    return streamPrivateBlob(
      file.blobUrl,
      "GET /api/production/projects/[id]/files/[fileId]/content",
      wantsDownload ? { fileName: file.fileName } : {},
    );
  } catch (error) {
    logError(
      {
        route:
          "GET /api/production/projects/[id]/files/[fileId]/content",
      },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
