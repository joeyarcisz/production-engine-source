// GLM Admin clone (module 3, wave 4B): donor safety/equipment/[equipId]
// route verbatim behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; equipId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, equipId } = await params;
    const body = await request.json();

    const item = await prisma.safetyEquipment.findFirst({
      where: { id: equipId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.item !== undefined) data.item = body.item.trim();
    if (body.quantity !== undefined) data.quantity = body.quantity;
    if (body.sourced !== undefined) data.sourced = body.sourced;
    if (body.assignedTo !== undefined) data.assignedTo = body.assignedTo?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;

    const updated = await prisma.safetyEquipment.update({
      where: { id: equipId },
      data,
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/safety/equipment/[equipId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; equipId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, equipId } = await params;

    const item = await prisma.safetyEquipment.findFirst({
      where: { id: equipId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.safetyEquipment.delete({ where: { id: equipId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/safety/equipment/[equipId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
