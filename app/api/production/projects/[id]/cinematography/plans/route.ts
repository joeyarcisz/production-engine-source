import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  CINEMATOGRAPHY_PLAN_INCLUDE,
  heuristicPlanExtraction,
  saveCinematographyPlanVersion,
  serializeCinematographyPlan,
} from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

type RouteContext = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const plans = await prisma.cinematographyPlan.findMany({
      where: { tenantId: auth.tenantId, projectId },
      orderBy: { updatedAt: "desc" },
      include: CINEMATOGRAPHY_PLAN_INCLUDE,
    });
    return NextResponse.json({ plans: plans.map(serializeCinematographyPlan) });
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/cinematography/plans" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POSTInner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => ({}));
    const rawOutput = typeof body.rawOutput === "string" ? body.rawOutput.trim() : "";
    if (rawOutput.length < 8) {
      return NextResponse.json({ error: "rawOutput is required" }, { status: 400 });
    }

    const plan = await saveCinematographyPlanVersion({
      tenantId: auth.tenantId,
      projectId,
      rawOutput,
      sourceMessageId:
        typeof body.sourceMessageId === "string" ? body.sourceMessageId : null,
      createdById: auth.id,
      extraction: heuristicPlanExtraction(rawOutput),
    });
    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/cinematography/plans" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
