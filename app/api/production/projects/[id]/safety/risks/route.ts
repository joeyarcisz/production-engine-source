// GLM Admin clone (module 3, wave 4B): donor safety/risks route verbatim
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

    const risks = await prisma.safetyRisk.findMany({
      where: { safetyPlanId: plan.id },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(risks);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/safety/risks" }, error);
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

    if (!body.sequence || !body.description || !body.severity || !body.mitigation) {
      return NextResponse.json(
        { error: "sequence, description, severity, and mitigation are required" },
        { status: 400 }
      );
    }

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    const maxSort = await prisma.safetyRisk.aggregate({
      where: { safetyPlanId: plan.id },
      _max: { sortOrder: true },
    });

    const risk = await prisma.safetyRisk.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam).
        tenantId: plan.tenantId,
        safetyPlanId: plan.id,
        sequence: body.sequence.trim(),
        description: body.description.trim(),
        severity: body.severity,
        mitigation: body.mitigation.trim(),
        status: body.status ?? "IDENTIFIED",
        sortOrder: body.sortOrder ?? (maxSort._max.sortOrder ?? -1) + 1,
      },
    });

    return NextResponse.json(risk, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/safety/risks" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
