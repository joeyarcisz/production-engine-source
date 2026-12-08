import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";

/** PE seam: donor Project.title is Project.name; re-exposed at the boundary. */
function shotListDonorShape<
  T extends { project: { id: string; name: string } },
>(row: T) {
  return { ...row, project: { id: row.project.id, title: row.project.name } };
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");

    const where = projectId ? { projectId } : {};

    const shotLists = await prisma.shotList.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
        location: true,
        _count: { select: { shots: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(shotLists.map(shotListDonorShape));
  } catch (error) {
    logError({ route: "GET /api/production/shotlists" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = await request.json();

    if (!body.title || typeof body.title !== "string" || !body.title.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }
    if (!body.projectId || typeof body.projectId !== "string") {
      return NextResponse.json(
        { error: "Project is required" },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "add a shot list",
    );
    if (closedError) return closedError;

    const locationId =
      typeof body.locationId === "string" && body.locationId.trim()
        ? body.locationId.trim()
        : null;
    if (
      locationId &&
      !(await prisma.projectLocation.findFirst({
        where: { projectId: body.projectId, locationId },
        select: { id: true },
      }))
    ) {
      return NextResponse.json(
        { error: "Location must be linked to this project" },
        { status: 409 },
      );
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(
      prisma.scheduleDay,
      body.scheduleDayId?.trim() || null,
    );
    if (deniedRelation) return deniedRelation;

    const shotList = await prisma.shotList.create({
      data: {
        tenantId: project.tenantId,
        projectId: body.projectId,
        title: body.title.trim(),
        sceneNumber: body.sceneNumber?.trim() || null,
        description: body.description?.trim() || null,
        locationId,
        scheduleDayId: body.scheduleDayId?.trim() || null,
      },
      include: {
        project: { select: { id: true, name: true } },
        location: true,
        _count: { select: { shots: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Created shot list "${shotList.title}"`,
        projectId: shotList.projectId,
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/production/shotlists (activity)" },
        activityError,
      );
    }

    return NextResponse.json(shotListDonorShape(shotList), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/shotlists" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
