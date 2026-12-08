// Review space: remove the newest version while nobody has decided on it.
// lib/review-space-server.ts (removeNewestVersion) holds the rules.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { deleteOwnedUpload } from "@/lib/private-blob-ownership";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import { removeNewestVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const ROUTE = "DELETE /api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; delId: string; versionId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, versionId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const closedRefusal = await refuseIfProjectClosed(id, "remove a version");
    if (closedRefusal) return closedRefusal;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const version = await prisma.deliverableVersion.findFirst({
      where: { id: versionId, deliverableId },
      select: { id: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    const removed = await removeNewestVersion(versionId);

    // The row is gone first, so nothing ever points at a missing file. A file
    // left behind is harmless but is logged, and the reply says so.
    let fileRemoved = removed.isLink;
    if (!removed.isLink) {
      try {
        // Only a cut this workspace reserved is deleted from the store.
        fileRemoved = (await deleteOwnedUpload(user.tenantId, removed.blobUrl)) === "deleted";
        // Gives back the storage this cut reserved, once the file is confirmed gone.
        await releaseUploadStorage(user.tenantId, removed.blobUrl);
      } catch (error) {
        logError({ route: ROUTE, versionId, step: "remove stored file" }, error);
      }
    }

    return NextResponse.json({ success: true, versionNumber: removed.versionNumber, fileRemoved });
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.code === "stale_version" || error.code === "decided") {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
    }
    logError({ route: ROUTE }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);
