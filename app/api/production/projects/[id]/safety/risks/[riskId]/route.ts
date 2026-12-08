// GLM Admin clone (module 3, wave 4B): donor safety/risks/[riskId] route
// verbatim behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; riskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, riskId } = await params;
    const body = await request.json();

    const item = await prisma.safetyRisk.findFirst({
      where: { id: riskId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.sequence !== undefined) data.sequence = body.sequence.trim();
    if (body.description !== undefined) data.description = body.description.trim();
    if (body.severity !== undefined) data.severity = body.severity;
    if (body.mitigation !== undefined) data.mitigation = body.mitigation.trim();
    if (body.status !== undefined) data.status = body.status;
    if (body.sortOrder !== undefined) data.sortOrder = body.sortOrder;

    const updated = await prisma.safetyRisk.update({
      where: { id: riskId },
      data,
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/safety/risks/[riskId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; riskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, riskId } = await params;

    const item = await prisma.safetyRisk.findFirst({
      where: { id: riskId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.safetyRisk.delete({ where: { id: riskId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/safety/risks/[riskId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
