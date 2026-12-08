import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";
import { isPressurePoint } from "@/lib/day-design";
import { formatZodError } from "@/lib/validations";

const UpdateSchema = z.object({
  morningNotes: z.string().nullable().optional(),
  lunchCheckNotes: z.string().nullable().optional(),
  wrapNotes: z.string().nullable().optional(),
  setupsPlanned: z.number().int().nullable().optional(),
  setupsCompleted: z.number().int().nullable().optional(),
  pagesPlanned: z.number().nullable().optional(),
  pagesCompleted: z.number().nullable().optional(),
  pressurePoints: z.array(z.string()).optional(),
});

async function GET_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true } },
        callSheet: { select: { id: true, shootDate: true, callTime: true } },
        setups: { orderBy: [{ sortOrder: "asc" }, { plannedAt: "asc" }] },
        mealEvents: { orderBy: { calledAt: "asc" } },
        companyMoves: { orderBy: { createdAt: "asc" } },
        _count: {
          select: { hotCosts: true, issues: true, weatherEvents: true },
        },
      },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { project, ...rest } = dpr;
    return NextResponse.json({
      ...rest,
      project: { id: project.id, title: project.name },
    });
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, projectId: true, status: true },
    });
    if (!existing)
      return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (existing.status === "wrapped") {
      return NextResponse.json(
        { error: "Cannot edit a wrapped DPR; it is a historical record" },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "edit this daily production report",
    );
    if (closedError) return closedError;

    const body = UpdateSchema.parse(await request.json());

    const data: Record<string, unknown> = {};
    if (body.morningNotes !== undefined) data.morningNotes = body.morningNotes;
    if (body.lunchCheckNotes !== undefined)
      data.lunchCheckNotes = body.lunchCheckNotes;
    if (body.wrapNotes !== undefined) data.wrapNotes = body.wrapNotes;
    if (body.setupsPlanned !== undefined)
      data.setupsPlanned = body.setupsPlanned;
    if (body.setupsCompleted !== undefined)
      data.setupsCompleted = body.setupsCompleted;
    if (body.pagesPlanned !== undefined) data.pagesPlanned = body.pagesPlanned;
    if (body.pagesCompleted !== undefined)
      data.pagesCompleted = body.pagesCompleted;
    if (body.pressurePoints !== undefined) {
      data.pressurePoints = body.pressurePoints.filter(isPressurePoint);
    }

    const updated = await prisma.dailyProductionReport.update({
      where: { id },
      data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated DPR",
        projectId: existing.projectId,
        metadata: { action: "update_dpr", dprId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/shoot/dprs/[id] (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/shoot/dprs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, projectId: true, status: true, shootDate: true },
    });
    if (!existing)
      return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (existing.status === "wrapped") {
      return NextResponse.json(
        { error: "Cannot delete a wrapped DPR; it is a historical record" },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "delete this daily production report",
    );
    if (closedError) return closedError;

    await prisma.dailyProductionReport.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted DPR for ${existing.shootDate.toDateString()}`,
        projectId: existing.projectId,
        metadata: { action: "delete_dpr", dprId: id },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/shoot/dprs/[id] (activity)" }, actErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/shoot/dprs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
