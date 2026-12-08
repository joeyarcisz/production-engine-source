import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const blockInclude = {
  location: true,
  shot: {
    select: {
      id: true,
      shotNumber: true,
      size: true,
      movement: true,
      lens: true,
      description: true,
    },
  },
};

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; blockId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, blockId } = await params;
    const body = await request.json();

    const data: Record<string, unknown> = {};
    if (body.blockType !== undefined) data.blockType = body.blockType;
    if (body.track !== undefined) data.track = body.track;
    if (body.startTime !== undefined) data.startTime = body.startTime;
    if (body.endTime !== undefined) data.endTime = body.endTime;
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.description !== undefined)
      data.description = body.description?.trim() || null;
    if (body.sortOrder !== undefined) data.sortOrder = body.sortOrder;
    if (body.shotId !== undefined) data.shotId = body.shotId || null;

    // Tenant ownership guard: the by-id update below is NOT auto-scoped.
    // findFirst (scoped) also binds the block to the requested schedule.
    const owned = await prisma.scheduleBlock.findFirst({
      where: { id: blockId, shootDayScheduleId: id },
      select: { id: true, shootDaySchedule: { select: { projectId: true } } },
    });
    if (!owned)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    const closedError = await refuseIfProjectClosed(owned.shootDaySchedule.projectId, "edit the schedule block");
    if (closedError) return closedError;

    if (body.locationId !== undefined) {
      const locationId =
        typeof body.locationId === "string" && body.locationId.trim()
          ? body.locationId.trim()
          : null;
      if (
        locationId &&
        !(await prisma.projectLocation.findFirst({
          where: { projectId: owned.shootDaySchedule.projectId, locationId },
          select: { id: true },
        }))
      ) {
        return NextResponse.json(
          { error: "Location must be linked to this project" },
          { status: 409 },
        );
      }
      data.locationId = locationId;
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.shot, body.shotId || null);
    if (deniedRelation) return deniedRelation;

    const block = await prisma.scheduleBlock.update({
      where: { id: blockId, shootDayScheduleId: id },
      data,
      include: blockInclude,
    });

    return NextResponse.json(block);
  } catch (error) {
    logError(
      {
        route:
          "PATCH /api/production/shoot-day-schedules/[id]/blocks/[blockId]",
      },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; blockId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, blockId } = await params;
    // Tenant ownership guard: findFirst is scoped, delete-by-id is not.
    const owned = await prisma.scheduleBlock.findFirst({
      where: { id: blockId, shootDayScheduleId: id },
      select: { id: true, shootDaySchedule: { select: { projectId: true } } },
    });
    if (!owned)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    const closedError = await refuseIfProjectClosed(owned.shootDaySchedule.projectId, "delete the schedule block");
    if (closedError) return closedError;
    await prisma.scheduleBlock.delete({ where: { id: blockId, shootDayScheduleId: id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      {
        route:
          "DELETE /api/production/shoot-day-schedules/[id]/blocks/[blockId]",
      },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
