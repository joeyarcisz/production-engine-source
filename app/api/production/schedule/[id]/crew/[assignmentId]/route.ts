import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

/** PE seam (C2): rateCents -> donor dollar `rate`, once at the boundary. */
function crewDonorShape<T extends { rateCents: number | null }>(row: T) {
  const { rateCents, ...rest } = row;
  return { ...rest, rate: rateCents === null ? null : rateCents / 100 };
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; assignmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { assignmentId } = await params;
    const body = await request.json();

    const existing = await prisma.scheduleCrewAssignment.findFirst({
      where: { id: assignmentId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.role !== undefined) data.role = body.role.trim();
    if (body.callTime !== undefined) data.callTime = body.callTime?.trim() || null;
    // PE seam (C2): donor dollar `rate` -> rateCents, once at the boundary.
    if (body.rate !== undefined)
      data.rateCents = body.rate != null ? Math.round(Number(body.rate) * 100) : null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.crewMemberId !== undefined) data.crewMemberId = body.crewMemberId || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.crewMember, body.crewMemberId || null);
    if (deniedRelation) return deniedRelation;

    const assignment = await prisma.scheduleCrewAssignment.update({
      where: { id: assignmentId },
      data,
    });

    return NextResponse.json(crewDonorShape(assignment));
  } catch (error) {
    logError({ route: "PATCH /api/production/schedule/[id]/crew/[assignmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; assignmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { assignmentId } = await params;
    // PE seam: scoped findFirst guard before the bare-id delete.
    const existing = await prisma.scheduleCrewAssignment.findFirst({
      where: { id: assignmentId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }
    await prisma.scheduleCrewAssignment.delete({ where: { id: assignmentId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/schedule/[id]/crew/[assignmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
