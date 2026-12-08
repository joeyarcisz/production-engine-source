// GLM Admin clone (module 3, wave 4B): donor safety/equipment route verbatim
// behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    const equipment = await prisma.safetyEquipment.findMany({
      where: { safetyPlanId: plan.id },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(equipment);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/safety/equipment" }, error);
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

    if (!body.item) {
      return NextResponse.json({ error: "item is required" }, { status: 400 });
    }

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    const equipment = await prisma.safetyEquipment.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam).
        tenantId: plan.tenantId,
        safetyPlanId: plan.id,
        item: body.item.trim(),
        quantity: body.quantity ?? 1,
        sourced: body.sourced ?? false,
        assignedTo: body.assignedTo?.trim() || null,
        notes: body.notes?.trim() || null,
      },
    });

    return NextResponse.json(equipment, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/safety/equipment" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
