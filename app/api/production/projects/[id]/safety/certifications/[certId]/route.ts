// GLM Admin clone (module 3, wave 4B): donor safety/certifications/[certId]
// route verbatim behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; certId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, certId } = await params;
    const body = await request.json();

    const item = await prisma.safetyCertification.findFirst({
      where: { id: certId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.crewMemberId !== undefined) data.crewMemberId = body.crewMemberId || null;
    if (body.personName !== undefined) data.personName = body.personName.trim();
    if (body.certType !== undefined) data.certType = body.certType.trim();
    if (body.certNumber !== undefined) data.certNumber = body.certNumber?.trim() || null;
    if (body.expirationDate !== undefined) data.expirationDate = body.expirationDate ? new Date(body.expirationDate) : null;
    if (body.fileUrl !== undefined) data.fileUrl = body.fileUrl || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.crewMember, body.crewMemberId || null);
    if (deniedRelation) return deniedRelation;

    const updated = await prisma.safetyCertification.update({
      where: { id: certId },
      data,
      include: { crewMember: { select: { id: true, name: true } } },
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/safety/certifications/[certId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; certId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, certId } = await params;

    const item = await prisma.safetyCertification.findFirst({
      where: { id: certId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.safetyCertification.delete({ where: { id: certId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/safety/certifications/[certId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
