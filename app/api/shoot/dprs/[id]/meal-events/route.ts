import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const CreateSchema = z.object({
  calledAt: adminDateInputSchema,
  restartedAt: adminDateInputSchema.optional(),
  notes: z.string().optional(),
});

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

    const closedError = await refuseIfProjectClosed(
      dpr.projectId,
      "log a meal break",
    );
    if (closedError) return closedError;

    const body = CreateSchema.parse(await request.json());

    const mealEvent = await prisma.mealEvent.create({
      data: {
        // tenantId stamped from the parent DPR (extension re-stamps as
        // defense-in-depth).
        tenantId: dpr.tenantId,
        dprId: id,
        calledAt: new Date(body.calledAt),
        restartedAt: body.restartedAt ? new Date(body.restartedAt) : null,
        penaltyUnits: 0,
        notes: body.notes ?? null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: "Logged meal event on DPR",
        projectId: dpr.projectId,
        metadata: {
          action: "create_meal_event",
          dprId: id,
          mealEventId: mealEvent.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/shoot/dprs/[id]/meal-events (activity)" },
        actErr,
      );
    }

    return NextResponse.json(mealEvent, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/shoot/dprs/[id]/meal-events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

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
      select: { id: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const mealEvents = await prisma.mealEvent.findMany({
      where: { dprId: id },
      orderBy: { calledAt: "asc" },
    });
    return NextResponse.json(mealEvents);
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs/[id]/meal-events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
