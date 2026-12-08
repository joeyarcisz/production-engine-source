import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { Prisma, ShootDayScheduleStatus } from "@prisma/client";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const schedule = await prisma.shootDaySchedule.findFirst({
      where: { id },
      include: {
        scheduleDay: {
          select: {
            id: true,
            date: true,
            startTime: true,
            wrapTime: true,
            locationName: true,
          },
        },
        blocks: {
          orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
          include: {
            shot: {
              select: {
                id: true,
                shotNumber: true,
                size: true,
                movement: true,
                lens: true,
                description: true,
              },
            },
            location: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!schedule) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(schedule);
  } catch (error) {
    logError({ route: "GET /api/production/shoot-day-schedules/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Send the schedule details as a JSON object." }, { status: 400 });
    }

    // PE seam: scoped findFirst guard before the bare-id update.
    const existing = await prisma.shootDaySchedule.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.projectId, "edit the day schedule");
    if (closedError) return closedError;

    if (body.title !== undefined && (typeof body.title !== "string" || !body.title.trim())) {
      return NextResponse.json({ error: "Enter a schedule title." }, { status: 400 });
    }
    if (body.status !== undefined && !Object.values(ShootDayScheduleStatus).includes(body.status)) {
      return NextResponse.json({ error: "Choose Draft, Published, or Live for the schedule status." }, { status: 400 });
    }
    if (body.notes !== undefined && body.notes !== null && typeof body.notes !== "string") {
      return NextResponse.json({ error: "Schedule notes must be text or empty." }, { status: 400 });
    }
    for (const [field, label] of [["callSheetId", "call sheet"], ["talentCallSheetId", "talent call sheet"]] as const) {
      if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
        return NextResponse.json({ error: `Choose a valid ${label} or leave it empty.` }, { status: 400 });
      }
    }

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.status !== undefined) data.status = body.status;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.callSheetId !== undefined) data.callSheetId = body.callSheetId || null;
    if (body.talentCallSheetId !== undefined) data.talentCallSheetId = body.talentCallSheetId || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.callSheet, body.callSheetId || null],
      [prisma.talentCallSheet, body.talentCallSheetId || null],
    ]);
    if (deniedRelation) return deniedRelation;

    const [callSheet, talentCallSheet] = await Promise.all([
      body.callSheetId ? prisma.callSheet.findFirst({ where: { id: body.callSheetId }, select: { projectId: true } }) : null,
      body.talentCallSheetId ? prisma.talentCallSheet.findFirst({ where: { id: body.talentCallSheetId }, select: { projectId: true } }) : null,
    ]);
    if ((body.callSheetId && !callSheet) || (body.talentCallSheetId && !talentCallSheet)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (callSheet && callSheet.projectId !== existing.projectId) {
      return NextResponse.json({ error: "Choose a call sheet from this project." }, { status: 409 });
    }
    if (talentCallSheet && talentCallSheet.projectId !== existing.projectId) {
      return NextResponse.json({ error: "Choose a talent call sheet from this project." }, { status: 409 });
    }

    const schedule = await prisma.shootDaySchedule.update({
      where: { id },
      data,
    });

    return NextResponse.json(schedule);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = error.meta?.target;
      const fields = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
      if (fields.some((field) => field.includes("callSheetId"))) {
        return NextResponse.json({ error: "This call sheet is already attached to another day schedule. Choose a different sheet, or detach it from the other schedule first." }, { status: 409 });
      }
      if (fields.some((field) => field.includes("talentCallSheetId"))) {
        return NextResponse.json({ error: "This talent call sheet is already attached to another day schedule. Choose a different sheet, or detach it from the other schedule first." }, { status: 409 });
      }
    }
    logError({ route: "PATCH /api/production/shoot-day-schedules/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    // PE seam: scoped findFirst guard before the bare-id delete.
    const existing = await prisma.shootDaySchedule.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.projectId, "delete the day schedule");
    if (closedError) return closedError;
    await prisma.shootDaySchedule.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/shoot-day-schedules/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
