import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  encodeGearMetadata,
  extractCinematographyPlan,
  loadSerializedPlan,
  saveCinematographyPlanVersion,
} from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

export const maxDuration = 300;

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

    const extraction = await extractCinematographyPlan(rawOutput);
    let plan = await saveCinematographyPlanVersion({
      tenantId: auth.tenantId,
      projectId,
      rawOutput,
      sourceMessageId:
        typeof body.sourceMessageId === "string" ? body.sourceMessageId : null,
      createdById: auth.id,
      extraction,
    });

    await Promise.all([
      prisma.cinematographyPlanAction.deleteMany({
        where: { tenantId: auth.tenantId, planId: plan.id, status: "proposed" },
      }),
      prisma.cinematographyGearSuggestion.deleteMany({
        where: { tenantId: auth.tenantId, planId: plan.id, status: "suggested" },
      }),
    ]);

    if (extraction.actions.length > 0) {
      await prisma.cinematographyPlanAction.createMany({
        data: extraction.actions.map((action) => ({
          tenantId: auth.tenantId,
          planId: plan.id,
          actionType: action.category,
          payload: {
            title: action.title,
            detail: action.detail,
            targetRole: action.targetRole ?? null,
            sourceText: action.sourceText ?? null,
            taskId: null,
          },
          status: "proposed",
        })),
      });
    }

    if (extraction.gearSuggestions.length > 0) {
      await prisma.cinematographyGearSuggestion.createMany({
        data: extraction.gearSuggestions.map((gear) => ({
          tenantId: auth.tenantId,
          planId: plan.id,
          name: gear.itemName,
          rationale: encodeGearMetadata({
            category: gear.category ?? null,
            quantity: gear.quantity,
            dailyRate: gear.dailyRate ?? null,
            notes: gear.notes ?? null,
          }),
          status: "suggested",
        })),
      });
    }

    plan = await loadSerializedPlan(auth.tenantId, projectId, plan.id);
    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/cinematography/plans/extract" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
