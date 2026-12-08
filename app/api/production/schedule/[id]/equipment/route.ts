import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

// Donor free-text schedule assignments coexist with the structured,
// catalog-linked project equipment inventory.

/** PE seam (C2): dailyRateCents -> donor dollar `dailyRate`, once at the boundary. */
function equipmentDonorShape<T extends { dailyRateCents: number | null }>(row: T) {
  const { dailyRateCents, ...rest } = row;
  return { ...rest, dailyRate: dailyRateCents === null ? null : dailyRateCents / 100 };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const assignments = await prisma.scheduleEquipmentAssignment.findMany({
      where: { scheduleDayId: id },
      orderBy: { itemName: "asc" },
    });

    return NextResponse.json(assignments.map(equipmentDonorShape));
  } catch (error) {
    logError({ route: "GET /api/production/schedule/[id]/equipment" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const scheduleDay = await prisma.scheduleDay.findFirst({ where: { id } });
    if (!scheduleDay) {
      return NextResponse.json({ error: "Schedule day not found" }, { status: 404 });
    }

    if (!body.itemName || typeof body.itemName !== "string" || !body.itemName.trim()) {
      return NextResponse.json({ error: "Item name is required" }, { status: 400 });
    }

    const assignment = await prisma.scheduleEquipmentAssignment.create({
      data: {
        tenantId: scheduleDay.tenantId,
        scheduleDayId: id,
        itemName: body.itemName.trim(),
        category: body.category?.trim() || null,
        quantity: body.quantity != null ? Number(body.quantity) : 1,
        // PE seam (C2): donor dollar `dailyRate` -> dailyRateCents, once here.
        dailyRateCents:
          body.dailyRate != null ? Math.round(Number(body.dailyRate) * 100) : null,
        notes: body.notes?.trim() || null,
      },
    });

    return NextResponse.json(equipmentDonorShape(assignment), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/schedule/[id]/equipment" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
