import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const CreateSchema = z.object({
  label: z.string().min(1),
  plannedAt: adminDateInputSchema.optional(),
  sortOrder: z.number().int().optional(),
  notes: z.string().optional(),
  shotIds: z.array(z.string()).optional(),
});

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, tenantId: true, projectId: true, status: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (dpr.status === "wrapped") {
      return NextResponse.json(
        { error: "Cannot modify a wrapped DPR" },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(dpr.projectId, "add a setup to this daily production report");
    if (closedError) return closedError;

    const body = CreateSchema.parse(await request.json());

    const setup = await prisma.dPRSetup.create({
      data: {
        // tenantId stamped from the parent DPR (extension re-stamps as
        // defense-in-depth).
        tenantId: dpr.tenantId,
        dprId: id,
        label: body.label,
        plannedAt: body.plannedAt ? new Date(body.plannedAt) : null,
        sortOrder: body.sortOrder ?? 0,
        notes: body.notes ?? null,
        shotIds: body.shotIds && body.shotIds.length > 0 ? body.shotIds : undefined,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added setup "${body.label}" to DPR`,
        projectId: dpr.projectId,
        metadata: { action: "create_dpr_setup", dprId: id, setupId: setup.id },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/dprs/[id]/setups (activity)" }, actErr);
    }

    return NextResponse.json(setup, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "POST /api/shoot/dprs/[id]/setups" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const setups = await prisma.dPRSetup.findMany({
      where: { dprId: id },
      orderBy: [{ sortOrder: "asc" }, { plannedAt: "asc" }],
    });
    return NextResponse.json(setups);
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs/[id]/setups" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
