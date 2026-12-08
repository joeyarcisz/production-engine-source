import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { syncProjectEquipmentToBudgetLine } from "@/lib/project-sourcing-budget-sync";
import { withTenantRoute } from "@/lib/route-tenant";

function integer(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

function shape<T extends { name: string; dailyRateCents: number | null }>(row: T) {
  return {
    ...row,
    itemName: row.name,
    dailyRate: row.dailyRateCents == null ? null : row.dailyRateCents / 100,
  };
}

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;
    return NextResponse.json(
      (await prisma.projectEquipment.findMany({
        where: { projectId: id },
        include: {
          gearItem: { select: { id: true, name: true, sku: true } },
        },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      })).map(shape),
    );
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/equipment" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;
    const body = await request.json();
    const name =
      typeof body.name === "string"
        ? body.name.trim()
        : typeof body.itemName === "string"
          ? body.itemName.trim()
          : "";
    const quantity = integer(body.quantity, 1);
    const dailyRateCents = body.dailyRateCents !== undefined
      ? (body.dailyRateCents == null ? null : integer(body.dailyRateCents, -1))
      : (body.dailyRate == null ? null : Math.round(Number(body.dailyRate) * 100));
    if (!name)
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    if (quantity < 1 || (dailyRateCents != null && dailyRateCents < 0))
      return NextResponse.json(
        { error: "Invalid quantity or daily rate" },
        { status: 400 },
      );

    let gearItemId: string | null = null;
    if (typeof body.gearItemId === "string" && body.gearItemId) {
      const gearItem = await prisma.gearItem.findFirst({
        where: { id: body.gearItemId, active: true },
        select: { id: true },
      });
      if (!gearItem)
        return NextResponse.json(
          { error: "Inventory item not found" },
          { status: 404 },
        );
      gearItemId = gearItem.id;
    }
    const equipment = await prisma.projectEquipment.create({
      data: {
        tenantId: auth.tenantId,
        projectId: id,
        gearItemId,
        name,
        category:
          typeof body.category === "string" && body.category.trim()
            ? body.category.trim()
            : null,
        quantity,
        dailyRateCents,
        notes:
          typeof body.notes === "string" && body.notes.trim()
            ? body.notes.trim()
            : null,
      },
    });
    await syncProjectEquipmentToBudgetLine(equipment.id).catch((error) =>
      logError(
        {
          route: "POST /api/production/projects/[id]/equipment",
          step: "budget-sync",
        },
        error,
      ),
    );
    return NextResponse.json(shape(equipment), { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/equipment" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
