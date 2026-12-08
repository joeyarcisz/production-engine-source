import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { formatZodError } from "@/lib/validations";

const DeltaItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  amount: z.number().finite(),
  category: z.string(),
});

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(["what_if", "upside", "downside", "client_ask"]).optional(),
  notes: z.string().nullable().optional(),
  deltas: z.array(DeltaItemSchema),
  computedSummary: z.record(z.string(), z.unknown()).optional(),
});

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  try {
    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const scenarios = await prisma.budgetScenario.findMany({
      where: { projectId: id, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        name: true,
        kind: true,
        notes: true,
        deltaJson: true,
        computedSummaryJson: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return NextResponse.json(scenarios);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/scenarios" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = CreateSchema.parse(await request.json());
    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const scenario = await prisma.budgetScenario.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: id,
        name: body.name,
        kind: body.kind ?? "what_if",
        notes: body.notes?.trim() || null,
        deltaJson: body.deltas as Prisma.InputJsonValue,
        computedSummaryJson: body.computedSummary
          ? (body.computedSummary as Prisma.InputJsonValue)
          : undefined,
      },
    });
    await logActivity({
      type: "created",
      description: `Saved budget scenario: ${scenario.name}`,
      projectId: id,
      metadata: {
        scenarioId: scenario.id,
        kind: scenario.kind,
        deltaCount: body.deltas.length,
      },
    }).catch((error) =>
      logError(
        { route: "POST /api/production/projects/[id]/scenarios (activity)" },
        error,
      ),
    );
    return NextResponse.json(scenario, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/production/projects/[id]/scenarios" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
