import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { SHOT_LIST_WORKFLOW_STATUSES } from "@/lib/production-types";

const SHOT_LIST_WORKFLOW_STATUS_SET = new Set<string>(
  SHOT_LIST_WORKFLOW_STATUSES,
);

/** PE seam: donor Project.title is Project.name; re-exposed at the boundary. */
function shotListDonorShape<
  T extends { project: { id: string; name: string } },
>(row: T) {
  return { ...row, project: { id: row.project.id, title: row.project.name } };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const shotList = await prisma.shotList.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
        location: true,
        shots: {
          orderBy: { sortOrder: "asc" },
          include: {
            location: true,
            equipmentRefs: { include: { projectEquipment: true } },
          },
        },
      },
    });

    if (!shotList) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(shotListDonorShape(shotList));
  } catch (error) {
    logError({ route: "GET /api/production/shotlists/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const existing = await prisma.shotList.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(existing.projectId, "edit the shot list");
    if (closedError) return closedError;

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.sceneNumber !== undefined)
      data.sceneNumber = body.sceneNumber?.trim() || null;
    if (body.description !== undefined)
      data.description = body.description?.trim() || null;
    if (body.locationId !== undefined) {
      const locationId =
        typeof body.locationId === "string" && body.locationId.trim()
          ? body.locationId.trim()
          : null;
      if (
        locationId &&
        !(await prisma.projectLocation.findFirst({
          where: { projectId: existing.projectId, locationId },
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
    if (body.scheduleDayId !== undefined)
      data.scheduleDayId = body.scheduleDayId || null;
    if (body.workflowStatus !== undefined) {
      if (
        typeof body.workflowStatus !== "string" ||
        !SHOT_LIST_WORKFLOW_STATUS_SET.has(body.workflowStatus)
      ) {
        return NextResponse.json(
          { error: "Invalid workflow status" },
          { status: 400 },
        );
      }
      data.workflowStatus = body.workflowStatus;
      if (body.workflowStatus !== existing.workflowStatus) {
        data.workflowUpdatedAt = new Date();
      }
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.scheduleDay, body.scheduleDayId || null);
    if (deniedRelation) return deniedRelation;

    const shotList = await prisma.shotList.update({
      where: { id },
      data,
      include: {
        project: { select: { id: true, name: true } },
        location: true,
        shots: {
          orderBy: { sortOrder: "asc" },
          include: {
            location: true,
            equipmentRefs: { include: { projectEquipment: true } },
          },
        },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated shot list",
        projectId: existing.projectId,
      });
    } catch (activityError) {
      logError(
        { route: "PATCH /api/production/shotlists/[id] (activity)" },
        activityError,
      );
    }

    return NextResponse.json(shotListDonorShape(shotList));
  } catch (error) {
    logError({ route: "PATCH /api/production/shotlists/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const toDelete = await prisma.shotList.findFirst({
      where: { id },
      select: { projectId: true },
    });
    if (!toDelete) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(toDelete.projectId, "delete the shot list");
    if (closedError) return closedError;
    await prisma.shotList.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted shot list",
        projectId: toDelete.projectId,
        metadata: { action: "delete" },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/production/shotlists/[id] (activity)" },
        activityError,
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/shotlists/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
