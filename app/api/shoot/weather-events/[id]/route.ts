import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  condition: z.string().min(1).optional(),
  impact: z.string().nullable().optional(),
  callChanged: z.boolean().optional(),
  notes: z.string().nullable().optional(),
  occurredAt: adminDateInputSchema.optional(),
});

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const event = await prisma.weatherEvent.findFirst({
      where: { id },
      include: { dpr: { select: { id: true, shootDate: true } } },
    });
    if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(event);
  } catch (error) {
    logError({ route: "GET /api/shoot/weather-events/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const existing = await prisma.weatherEvent.findFirst({
      where: { id },
      select: { id: true, projectId: true, condition: true },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "edit a weather event",
    );
    if (closedError) return closedError;

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.WeatherEventUpdateInput = {};
    if (body.condition !== undefined) data.condition = body.condition;
    if (body.impact !== undefined) data.impact = body.impact;
    if (body.callChanged !== undefined) data.callChanged = body.callChanged;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.occurredAt !== undefined) data.occurredAt = new Date(body.occurredAt);

    const updated = await prisma.weatherEvent.update({
      where: { id },
      data,
      include: { dpr: { select: { id: true, shootDate: true } } },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated weather event: ${updated.condition}`,
        projectId: existing.projectId,
        metadata: { action: "update_weather_event", weatherEventId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/shoot/weather-events/[id] (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "PATCH /api/shoot/weather-events/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const existing = await prisma.weatherEvent.findFirst({
      where: { id },
      select: { id: true, projectId: true, condition: true },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "delete a weather event",
    );
    if (closedError) return closedError;

    await prisma.weatherEvent.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted weather event: ${existing.condition}`,
        projectId: existing.projectId,
        metadata: { action: "delete_weather_event", weatherEventId: id },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/shoot/weather-events/[id] (activity)" }, actErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/shoot/weather-events/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
