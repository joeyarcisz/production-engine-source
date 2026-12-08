import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import {
  DEFAULT_PROJECT_LOCATION_STATUS,
  parseProjectLocationStatus,
  projectLocationStatusError,
} from "@/lib/project-location-status";

const DEFAULT_PROJECT_LOCATION_ROLE = "Scout option";

function stringField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function shapeProjectLocation<T extends { location: { dayRateCents: number | null } }>(row: T) {
  return {
    ...row,
    location: {
      ...row.location,
      dailyRate: row.location.dayRateCents == null ? null : row.location.dayRateCents / 100,
    },
  };
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; locationId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, locationId } = await params;
    const body = await request.json();

    const existing = await prisma.projectLocation.findFirst({
      where: { projectId: id, locationId },
    });

    if (!existing) {
      return NextResponse.json({ error: "Link not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "change a project location");
    if (closedRefusal) return closedRefusal;

    const data: Prisma.ProjectLocationUpdateInput = {};
    if (Object.prototype.hasOwnProperty.call(body, "role")) {
      data.role = stringField(body.role) || DEFAULT_PROJECT_LOCATION_ROLE;
    }
    if (Object.prototype.hasOwnProperty.call(body, "status")) {
      const status = parseProjectLocationStatus(body.status);
      if (!status.ok) {
        return NextResponse.json(projectLocationStatusError(status.allowed), {
          status: 400,
        });
      }
      data.status = status.status ?? DEFAULT_PROJECT_LOCATION_STATUS;
    }
    if (Object.prototype.hasOwnProperty.call(body, "notes")) {
      data.notes = stringField(body.notes);
    }
    if (Object.prototype.hasOwnProperty.call(body, "shootStartAt")) {
      data.shootStartAt = stringField(body.shootStartAt) ? new Date(body.shootStartAt) : null;
    }
    if (Object.prototype.hasOwnProperty.call(body, "shootEndAt")) {
      data.shootEndAt = stringField(body.shootEndAt) ? new Date(body.shootEndAt) : null;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "No project location fields supplied" }, { status: 400 });
    }

    const projectLocation = await prisma.projectLocation.update({
      where: { id: existing.id },
      data,
      include: {
        location: {
          include: {
            photos: { orderBy: { sortOrder: "asc" } },
            agreements: { orderBy: { createdAt: "desc" } },
          },
        },
      },
    });

    return NextResponse.json(shapeProjectLocation(projectLocation));
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/locations/[locationId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; locationId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, locationId } = await params;
    const existing = await prisma.projectLocation.findFirst({
      where: { projectId: id, locationId },
    });

    if (!existing) {
      return NextResponse.json({ error: "Link not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "unlink a location");
    if (closedRefusal) return closedRefusal;

    await prisma.projectLocation.delete({ where: { id: existing.id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/locations/[locationId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
