import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { deleteOwnedUpload } from "@/lib/private-blob-ownership";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import { prisma } from "@/lib/prisma";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; assetId: string }> }
) {
  try {
    const { projectId, assetId } = await params;

    const session = await getClientSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const asset = await prisma.portalAsset.findFirst({
      where: { id: assetId },
    });

    if (!asset || asset.projectId !== projectId) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }

    if (asset.uploadedBy !== "client") {
      return NextResponse.json(
        { error: "You can only delete your own uploads" },
        { status: 403 }
      );
    }

    // Deletes the bytes only when this workspace reserved them; an outside or
    // older link keeps its bytes and only the row goes.
    await deleteOwnedUpload(asset.tenantId, asset.blobUrl);
    await prisma.portalAsset.delete({ where: { id: assetId } });
    // Gives back the storage this upload reserved, once the file is confirmed gone.
    await releaseUploadStorage(asset.tenantId, asset.blobUrl);

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/portal/projects/[projectId]/assets/[assetId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const DELETE = withPortalRoute(DELETE_inner);
