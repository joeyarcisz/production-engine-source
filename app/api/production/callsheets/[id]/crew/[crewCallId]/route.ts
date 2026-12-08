import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; crewCallId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, crewCallId } = await params;
    const body = await request.json();

    const existing = await prisma.crewCall.findFirst({
      where: { id: crewCallId, callSheetId: id },
      include: { callSheet: { select: { projectId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Crew call not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(existing.callSheet.projectId, "edit crew on this call sheet");
    if (closedError) return closedError;

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.role !== undefined) data.role = body.role.trim();
    if (body.callTime !== undefined) data.callTime = body.callTime.trim();
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.crewMemberId !== undefined) data.crewMemberId = body.crewMemberId || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.crewMember, body.crewMemberId || null);
    if (deniedRelation) return deniedRelation;

    const crewCall = await prisma.crewCall.update({
      where: { id: crewCallId },
      data,
    });

    return NextResponse.json(crewCall);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/crew/[crewCallId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; crewCallId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, crewCallId } = await params;
    const existing = await prisma.crewCall.findFirst({
      where: { id: crewCallId, callSheetId: id },
      include: { callSheet: { select: { projectId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Crew call not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.callSheet.projectId, "remove crew from this call sheet");
    if (closedError) return closedError;

    await prisma.crewCall.delete({ where: { id: crewCallId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/crew/[crewCallId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
