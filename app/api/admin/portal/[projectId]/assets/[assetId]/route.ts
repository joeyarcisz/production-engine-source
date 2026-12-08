import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { deleteOwnedUpload } from "@/lib/private-blob-ownership";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; assetId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId, assetId } = await params;
    const asset = await prisma.portalAsset.findFirst({ where: { id: assetId } });
    if (!asset || asset.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Deletes the bytes only when this workspace reserved them; an outside or
    // older link keeps its bytes and only the row goes.
    await deleteOwnedUpload(asset.tenantId, asset.blobUrl);
    await prisma.portalAsset.delete({ where: { id: assetId } });
    // Gives back the storage this upload reserved, once the file is confirmed gone.
    await releaseUploadStorage(asset.tenantId, asset.blobUrl);

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/portal/[projectId]/assets/[assetId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);
