import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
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

    const refs = await prisma.shotCreativeRef.findMany({
      where: { shotId },
      include: {
        referenceItem: {
          select: { id: true, title: true, fileUrl: true, category: true },
        },
        treatmentFile: {
          select: { id: true, fileName: true, fileUrl: true },
        },
      },
    });

    return NextResponse.json(refs);
  } catch (error) {
    logError({ route: "GET /api/production/shotlists/[id]/shots/[shotId]/creative-refs" }, error);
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

    if (!body.referenceItemId && !body.treatmentFileId) {
      return NextResponse.json(
        { error: "referenceItemId or treatmentFileId is required" },
        { status: 400 }
      );
    }

    // PE seam: scoped parent lookup supplies the explicit tenantId stamp.
    const shot = await prisma.shot.findFirst({
      where: { id: shotId, shotListId: id },
      select: { id: true, tenantId: true, shotList: { select: { projectId: true } } },
    });
    if (!shot) {
      return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(shot.shotList.projectId, "attach a shot reference");
    if (closedError) return closedError;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.referenceItem, body.referenceItemId],
      [prisma.treatmentFile, body.treatmentFileId],
    ]);
    if (deniedRelation) return deniedRelation;

    const ref = await prisma.shotCreativeRef.create({
      data: {
        tenantId: shot.tenantId,
        shotId,
        referenceItemId: body.referenceItemId || null,
        treatmentFileId: body.treatmentFileId || null,
        notes: body.notes?.trim() || null,
      },
    });

    return NextResponse.json(ref, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/shotlists/[id]/shots/[shotId]/creative-refs" }, error);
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

    const existing = await prisma.shotCreativeRef.findFirst({
      where: { id: assignmentId, shotId, shot: { shotListId: id } },
      include: { shot: { select: { shotList: { select: { projectId: true } } } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Creative ref not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.shot.shotList.projectId, "remove a shot reference");
    if (closedError) return closedError;

    await prisma.shotCreativeRef.delete({ where: { id: assignmentId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/shotlists/[id]/shots/[shotId]/creative-refs" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
