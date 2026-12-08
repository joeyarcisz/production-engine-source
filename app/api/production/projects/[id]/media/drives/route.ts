// GLM Admin clone (module 3, wave 4B): donor
// app/api/production/projects/[id]/media/drives/route.ts verbatim behind the
// withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const drives = await prisma.mediaDrive.findMany({
      where: { projectId: id },
      orderBy: [{ shootDay: "asc" }, { createdAt: "asc" }],
    });

    return NextResponse.json(drives);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/media/drives" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const body = await request.json();

    if (!body.label?.trim() || !body.format?.trim() || !body.capacity?.trim() || !body.cameraSource?.trim()) {
      return NextResponse.json(
        { error: "label, format, capacity, and cameraSource are required" },
        { status: 400 }
      );
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedScheduleDay = await assertRelationTenant(prisma.scheduleDay, body.scheduleDayId);
    if (deniedScheduleDay) return deniedScheduleDay;

    const drive = await prisma.mediaDrive.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam; donor create
        // had no tenant column).
        tenantId: project.tenantId,
        projectId: id,
        label: body.label.trim(),
        format: body.format.trim(),
        capacity: body.capacity.trim(),
        cameraSource: body.cameraSource.trim(),
        shootDay: body.shootDay?.trim() || null,
        scheduleDayId: body.scheduleDayId || null,
        backupStatus: body.backupStatus || "PRIMARY",
        shippingTracker: body.shippingTracker?.trim() || null,
        recipient: body.recipient?.trim() || null,
        notes: body.notes?.trim() || null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added media drive${drive.label ? `: ${drive.label}` : ""}`,
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "POST /api/production/projects/[id]/media/drives logActivity" }, logErr);
    }

    return NextResponse.json(drive, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/media/drives" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
