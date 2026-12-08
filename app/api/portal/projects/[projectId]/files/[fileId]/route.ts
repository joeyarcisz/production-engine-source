import { withPortalRoute } from "@/lib/portal-route";
import { requireTenant } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { deleteOwnedUpload } from "@/lib/private-blob-ownership";
import { releaseUploadStorage } from "@/lib/billing/storage-release";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; fileId: string }> }
) {
  const session = await getClientSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId, fileId } = await params;
  if (!(await hasProjectAccess(projectId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const file = await prisma.projectFile.findFirst({
      where: { id: fileId, projectId },
    });
    if (!file) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (file.uploadedBy !== "client") {
      return NextResponse.json({ error: "You can only delete your own uploads" }, { status: 403 });
    }

    // Deletes the bytes only when this workspace reserved them; an outside or
    // older link keeps its bytes and only the row goes.
    await deleteOwnedUpload(requireTenant().tenantId, file.blobUrl);
    await prisma.projectFile.delete({ where: { id: fileId } });
    // Gives back the storage this upload reserved, once the file is confirmed gone.
    await releaseUploadStorage(requireTenant().tenantId, file.blobUrl);

    const clientName = session.type === "user" ? session.user.name : "Client";
    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        type: "file_deleted",
        message: `${clientName} removed ${file.fileName}`,
        forAdmin: true,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/portal/projects/[projectId]/files/[fileId]" }, error);
    return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 });
  }
}

export const DELETE = withPortalRoute(DELETE_inner);
