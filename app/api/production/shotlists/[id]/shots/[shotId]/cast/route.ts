import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

type Params = { params: Promise<{ id: string; shotId: string }> };

async function GET_inner(
  _request: Request,
  { params }: Params
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { shotId } = await params;

    const assignments = await prisma.shotCastAssignment.findMany({
      where: { shotId },
      include: {
        projectCast: {
          select: {
            id: true,
            characterName: true,
            castMember: {
              select: { id: true, name: true, photoUrl: true },
            },
          },
        },
      },
    });

    return NextResponse.json(assignments);
  } catch (error) {
    logError({ route: "GET /api/production/shotlists/[id]/shots/[shotId]/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: Params
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, shotId } = await params;
    const body = await request.json();

    if (!body.projectCastId) {
      return NextResponse.json({ error: "projectCastId is required" }, { status: 400 });
    }

    // PE seam: scoped parent lookup supplies the explicit tenantId stamp.
    const shot = await prisma.shot.findFirst({
      where: { id: shotId, shotListId: id },
      select: { id: true, tenantId: true, shotList: { select: { projectId: true } } },
    });
    if (!shot) {
      return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(shot.shotList.projectId, "assign cast to the shot");
    if (closedError) return closedError;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedProjectCast = await assertRelationTenant(prisma.projectCast, body.projectCastId);
    if (deniedProjectCast) return deniedProjectCast;

    const assignment = await prisma.shotCastAssignment.create({
      data: {
        tenantId: shot.tenantId,
        shotId,
        projectCastId: body.projectCastId,
        notes: body.notes?.trim() || null,
      },
    });

    return NextResponse.json(assignment, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/shotlists/[id]/shots/[shotId]/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  request: Request,
  { params }: Params
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, shotId } = await params;
    const { searchParams } = new URL(request.url);
    const assignmentId = searchParams.get("assignmentId");

    if (!assignmentId) {
      return NextResponse.json({ error: "assignmentId is required" }, { status: 400 });
    }

    const existing = await prisma.shotCastAssignment.findFirst({
      where: { id: assignmentId, shotId, shot: { shotListId: id } },
      include: { shot: { select: { shotList: { select: { projectId: true } } } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.shot.shotList.projectId, "remove cast from the shot");
    if (closedError) return closedError;

    await prisma.shotCastAssignment.delete({ where: { id: assignmentId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/shotlists/[id]/shots/[shotId]/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
