import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

function shape<T extends { name: string; dailyRateCents: number | null }>(row: T) { return { ...row, itemName: row.name, dailyRate: row.dailyRateCents == null ? null : row.dailyRateCents / 100 }; }

async function PATCHInner(request: Request, { params }: { params: Promise<{ id: string; equipmentId: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id, equipmentId } = await params;
    const existing = await prisma.projectEquipment.findFirst({ where: { id: equipmentId, projectId: id }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const body = await request.json();
    const data: { name?: string; category?: string | null; quantity?: number; dailyRateCents?: number | null; notes?: string | null } = {};
    if (body.name !== undefined || body.itemName !== undefined) {
      const value = String(body.name ?? body.itemName).trim();
      if (!value) return NextResponse.json({ error: "Name is required" }, { status: 400 });
      data.name = value;
    }
    if (body.category !== undefined) data.category = typeof body.category === "string" && body.category.trim() ? body.category.trim() : null;
    if (body.quantity !== undefined) { const value = Number(body.quantity); if (!Number.isInteger(value) || value < 1) return NextResponse.json({ error: "Invalid quantity" }, { status: 400 }); data.quantity = value; }
    if (body.dailyRateCents !== undefined) { const value = body.dailyRateCents == null ? null : Number(body.dailyRateCents); if (value != null && (!Number.isInteger(value) || value < 0)) return NextResponse.json({ error: "Invalid daily rate" }, { status: 400 }); data.dailyRateCents = value; }
    else if (body.dailyRate !== undefined) { const value = body.dailyRate == null ? null : Math.round(Number(body.dailyRate) * 100); if (value != null && (!Number.isInteger(value) || value < 0)) return NextResponse.json({ error: "Invalid daily rate" }, { status: 400 }); data.dailyRateCents = value; }
    if (body.notes !== undefined) data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null;
    return NextResponse.json(shape(await prisma.projectEquipment.update({ where: { id: equipmentId }, data })));
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/equipment/[equipmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, { params }: { params: Promise<{ id: string; equipmentId: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id, equipmentId } = await params;
    const existing = await prisma.projectEquipment.findFirst({ where: { id: equipmentId, projectId: id }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    await prisma.projectEquipment.delete({ where: { id: equipmentId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/equipment/[equipmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
