import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

/** PE seam (C2): dailyRateCents -> donor dollar `dailyRate`, once at the boundary. */
function equipmentDonorShape<T extends { dailyRateCents: number | null }>(row: T) {
  const { dailyRateCents, ...rest } = row;
  return { ...rest, dailyRate: dailyRateCents === null ? null : dailyRateCents / 100 };
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; assignmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, assignmentId } = await params;
    const body = await request.json();

    const existing = await prisma.scheduleEquipmentAssignment.findFirst({
      where: { id: assignmentId, scheduleDayId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.itemName !== undefined) data.itemName = body.itemName.trim();
    if (body.category !== undefined) data.category = body.category?.trim() || null;
    if (body.quantity !== undefined) data.quantity = Number(body.quantity);
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.dailyRateCents !== undefined) {
      const value = body.dailyRateCents == null ? null : Number(body.dailyRateCents);
      if (value != null && (!Number.isInteger(value) || value < 0)) return NextResponse.json({ error: "Invalid daily rate" }, { status: 400 });
      data.dailyRateCents = value;
    } else if (body.dailyRate !== undefined) {
      const dollars = body.dailyRate == null ? null : Number(body.dailyRate);
      if (dollars != null && (!Number.isFinite(dollars) || dollars < 0)) return NextResponse.json({ error: "Invalid daily rate" }, { status: 400 });
      data.dailyRateCents = dollars == null ? null : Math.round(dollars * 100);
    }

    const assignment = await prisma.scheduleEquipmentAssignment.update({
      where: { id: assignmentId },
      data,
    });

    return NextResponse.json(equipmentDonorShape(assignment));
  } catch (error) {
    logError({ route: "PATCH /api/production/schedule/[id]/equipment/[assignmentId]" }, error);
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
    const { id, assignmentId } = await params;
    // PE seam: scoped findFirst guard before the bare-id delete.
    const existing = await prisma.scheduleEquipmentAssignment.findFirst({
      where: { id: assignmentId, scheduleDayId: id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
    }
    await prisma.scheduleEquipmentAssignment.delete({ where: { id: assignmentId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/schedule/[id]/equipment/[assignmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
