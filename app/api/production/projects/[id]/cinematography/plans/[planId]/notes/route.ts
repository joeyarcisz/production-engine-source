import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { loadSerializedPlan } from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

type RouteContext = { params: Promise<{ id: string; planId: string }> };

async function POSTInner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId, planId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const existing = await prisma.cinematographyPlan.findFirst({
      where: { id: planId, tenantId: auth.tenantId, projectId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const note = typeof body.body === "string" ? body.body.trim() : "";
    if (!note) {
      return NextResponse.json({ error: "Note is required" }, { status: 400 });
    }

    await prisma.cinematographyPlanNote.create({
      data: {
        tenantId: auth.tenantId,
        planId,
        body: note,
        authorUserId: auth.id,
      },
    });
    const plan = await loadSerializedPlan(auth.tenantId, projectId, planId);
    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/cinematography/plans/[planId]/notes" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
