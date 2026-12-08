import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  label: z.string().min(1).optional(),
  plannedAt: adminDateInputSchema.nullable().optional(),
  actualStartAt: adminDateInputSchema.nullable().optional(),
  actualEndAt: adminDateInputSchema.nullable().optional(),
  completed: z.boolean().optional(),
});

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; setupId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id, setupId } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, projectId: true, status: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const setup = await prisma.dPRSetup.findFirst({
      where: { id: setupId, dprId: id },
      select: { id: true },
    });
    if (!setup) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (dpr.status === "wrapped") {
      return NextResponse.json(
        { error: "Cannot modify a wrapped DPR" },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(dpr.projectId, "update this setup");
    if (closedError) return closedError;

    const body = UpdateSchema.parse(await request.json());
    const updated = await prisma.dPRSetup.update({
      where: { id: setup.id, dprId: id },
      data: {
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.plannedAt !== undefined ? { plannedAt: normalizeAdminDateInput(body.plannedAt) } : {}),
        ...(body.actualStartAt !== undefined ? { actualStartAt: normalizeAdminDateInput(body.actualStartAt) } : {}),
        ...(body.actualEndAt !== undefined ? { actualEndAt: normalizeAdminDateInput(body.actualEndAt) } : {}),
        ...(body.completed !== undefined ? { completed: body.completed } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "PATCH /api/shoot/dprs/[id]/setups/[setupId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
