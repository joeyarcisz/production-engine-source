import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";

const PatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  kind: z.enum(["what_if", "upside", "downside", "client_ask"]).optional(),
  notes: z.string().nullable().optional(),
  deltas: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        amount: z.number().finite(),
        category: z.string(),
      }),
    )
    .optional(),
  computedSummary: z.record(z.string(), z.unknown()).optional(),
});

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; scenarioId: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id, scenarioId } = await params;
  try {
    const body = PatchSchema.parse(await request.json());
    const owned = await prisma.budgetScenario.findFirst({
      where: { id: scenarioId, projectId: id, deletedAt: null },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const data: Prisma.BudgetScenarioUpdateInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.kind !== undefined) data.kind = body.kind;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.deltas !== undefined) {
      data.deltaJson = body.deltas as Prisma.InputJsonValue;
    }
    if (body.computedSummary !== undefined) {
      data.computedSummaryJson = body.computedSummary as Prisma.InputJsonValue;
    }
    const scenario = await prisma.budgetScenario.update({
      where: { id: scenarioId },
      data,
    });
    return NextResponse.json(scenario);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError(
      { route: "PATCH /api/production/projects/[id]/scenarios/[scenarioId]" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; scenarioId: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id, scenarioId } = await params;
  try {
    const owned = await prisma.budgetScenario.findFirst({
      where: { id: scenarioId, projectId: id, deletedAt: null },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const scenario = await prisma.budgetScenario.update({
      where: { id: scenarioId },
      data: { deletedAt: new Date() },
    });
    await logActivity({
      type: "updated",
      description: `Archived budget scenario: ${scenario.name}`,
      projectId: id,
      metadata: { scenarioId, action: "archive" },
    }).catch((error) =>
      logError(
        {
          route:
            "DELETE /api/production/projects/[id]/scenarios/[scenarioId] (activity)",
        },
        error,
      ),
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/scenarios/[scenarioId]" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
