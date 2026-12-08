import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import {
  checkStoredUrl,
  deleteOwnedUpload,
  REFUSED_STORED_URL_MESSAGE,
} from "@/lib/private-blob-ownership";
import { randomBytes } from "crypto";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId, deliverableId } = await params;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId },
    });

    if (!deliverable || deliverable.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const files = await prisma.downloadableFile.findMany({
      where: { deliverableId },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(files);
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/deliverables/[deliverableId]/files" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId, deliverableId } = await params;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId },
    });

    if (!deliverable || deliverable.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = await request.json();

    if (!body.fileName || !body.fileSize || !body.fileType || !body.blobUrl || !body.formatLabel) {
      return NextResponse.json(
        { error: "fileName, fileSize, fileType, blobUrl, and formatLabel are required" },
        { status: 400 }
      );
    }

    // The link is streamed back with the private store's credentials, so it
    // must be an upload this workspace reserved, or a link to somewhere else.
    if (typeof body.blobUrl !== "string" || (await checkStoredUrl(requireTenant().tenantId, body.blobUrl)) === "refused") {
      return NextResponse.json({ error: REFUSED_STORED_URL_MESSAGE }, { status: 400 });
    }

    const file = await prisma.downloadableFile.create({
      data: {
        tenantId: requireTenant().tenantId,
        deliverableId,
        fileName: body.fileName,
        fileSize: body.fileSize,
        fileType: body.fileType,
        blobUrl: body.blobUrl,
        formatLabel: body.formatLabel,
        // Override the schema's @default(cuid()) with a crypto-random
        // token. cuid is collision-resistant but partially predictable,
        // and this token gates download access. 24 random bytes →
        // 32 url-safe chars, same shape as lib/share-tokens.ts.
        downloadToken: randomBytes(24).toString("base64url"),
      },
    });

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        type: "deliverable_ready",
        message: `Final files are ready for download: "${deliverable.title}"`,
        forAdmin: false,
      },
    });

    return NextResponse.json(file, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/admin/portal/[projectId]/deliverables/[deliverableId]/files" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const url = new URL(request.url);
    const fileId = url.searchParams.get("fileId");
    if (!fileId) return NextResponse.json({ error: "fileId required" }, { status: 400 });

    const file = await prisma.downloadableFile.findFirst({ where: { id: fileId } });
    const { deliverableId } = await params;
    if (!file || file.deliverableId !== deliverableId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Deletes the bytes only when this workspace reserved them; an outside or
    // older link keeps its bytes and only the row goes.
    await deleteOwnedUpload(requireTenant().tenantId, file.blobUrl);
    await prisma.downloadableFile.delete({ where: { id: fileId } });
    // Gives back the storage this upload reserved, once the file is confirmed gone.
    await releaseUploadStorage(requireTenant().tenantId, file.blobUrl);

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/portal/[projectId]/deliverables/[deliverableId]/files" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
