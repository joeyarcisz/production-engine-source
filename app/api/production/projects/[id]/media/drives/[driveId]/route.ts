// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/media/drives/[driveId]/route.ts verbatim
// behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; driveId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, driveId } = await params;
    const body = await request.json();

    const existing = await prisma.mediaDrive.findFirst({
      where: { id: driveId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.label !== undefined) data.label = body.label.trim();
    if (body.format !== undefined) data.format = body.format.trim();
    if (body.capacity !== undefined) data.capacity = body.capacity.trim();
    if (body.cameraSource !== undefined) data.cameraSource = body.cameraSource.trim();
    if (body.shootDay !== undefined) data.shootDay = body.shootDay?.trim() || null;
    if (body.scheduleDayId !== undefined) data.scheduleDayId = body.scheduleDayId || null;
    if (body.backupStatus !== undefined) data.backupStatus = body.backupStatus;
    if (body.shippingTracker !== undefined) data.shippingTracker = body.shippingTracker?.trim() || null;
    if (body.recipient !== undefined) data.recipient = body.recipient?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.scheduleDay, body.scheduleDayId || null);
    if (deniedRelation) return deniedRelation;

    const drive = await prisma.mediaDrive.update({
      where: { id: driveId },
      data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated media drive",
        metadata: { action: "edit" },
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "PATCH /api/production/projects/[id]/media/drives/[driveId] logActivity" }, logErr);
    }

    return NextResponse.json(drive);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/media/drives/[driveId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; driveId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, driveId } = await params;

    const existing = await prisma.mediaDrive.findFirst({
      where: { id: driveId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.mediaDrive.delete({ where: { id: driveId } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted media drive",
        metadata: { action: "delete" },
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "DELETE /api/production/projects/[id]/media/drives/[driveId] logActivity" }, logErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/media/drives/[driveId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
