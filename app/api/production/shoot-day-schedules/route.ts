import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertProjectTenant, assertRelationTenants, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { Prisma } from "@prisma/client";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");

    const where: Prisma.ShootDayScheduleWhereInput = {};
    if (projectId) {
      where.projectId = projectId;
    }

    const schedules = await prisma.shootDaySchedule.findMany({
      where,
      include: {
        _count: { select: { blocks: true } },
        scheduleDay: {
          select: {
            id: true,
            date: true,
            startTime: true,
            wrapTime: true,
            locationName: true,
          },
        },
      },
      orderBy: { scheduleDay: { date: "asc" } },
    });

    return NextResponse.json(schedules);
  } catch (error) {
    logError({ route: "GET /api/production/shoot-day-schedules" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Send the schedule details as a JSON object." }, { status: 400 });
    }

    if (typeof body.projectId !== "string" || !body.projectId.trim()) {
      return NextResponse.json({ error: "Choose a project before creating a day schedule." }, { status: 400 });
    }
    const ownershipError = await assertProjectTenant(body.projectId, user.tenantId);
    if (ownershipError) return ownershipError;
    const closedError = await refuseIfProjectClosed(body.projectId, "add a day schedule");
    if (closedError) return closedError;
    if (typeof body.scheduleDayId !== "string" || !body.scheduleDayId.trim()) {
      return NextResponse.json({ error: "Choose a shoot day before creating its schedule." }, { status: 400 });
    }
    if (typeof body.title !== "string" || !body.title.trim()) {
      return NextResponse.json({ error: "Enter a schedule title." }, { status: 400 });
    }
    if (body.notes !== undefined && body.notes !== null && typeof body.notes !== "string") {
      return NextResponse.json({ error: "Schedule notes must be text or empty." }, { status: 400 });
    }
    for (const [field, label] of [["callSheetId", "call sheet"], ["talentCallSheetId", "talent call sheet"]] as const) {
      if (body[field] !== undefined && body[field] !== null && typeof body[field] !== "string") {
        return NextResponse.json({ error: `Choose a valid ${label} or leave it empty.` }, { status: 400 });
      }
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.scheduleDay, body.scheduleDayId],
      [prisma.callSheet, body.callSheetId],
      [prisma.talentCallSheet, body.talentCallSheetId],
    ]);
    if (deniedRelation) return deniedRelation;

    // Tenant ownership alone does not keep the day and its sheets on this job.
    // Sheets may come from another date, but not from another project.
    const [day, callSheet, talentCallSheet] = await Promise.all([
      prisma.scheduleDay.findFirst({ where: { id: body.scheduleDayId }, select: { projectId: true } }),
      body.callSheetId ? prisma.callSheet.findFirst({ where: { id: body.callSheetId }, select: { projectId: true } }) : null,
      body.talentCallSheetId ? prisma.talentCallSheet.findFirst({ where: { id: body.talentCallSheetId }, select: { projectId: true } }) : null,
    ]);
    if (!day || (body.callSheetId && !callSheet) || (body.talentCallSheetId && !talentCallSheet)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (day.projectId !== body.projectId) {
      return NextResponse.json({ error: "Choose a shoot day from this project." }, { status: 409 });
    }
    if (callSheet && callSheet.projectId !== body.projectId) {
      return NextResponse.json({ error: "Choose a call sheet from this project." }, { status: 409 });
    }
    if (talentCallSheet && talentCallSheet.projectId !== body.projectId) {
      return NextResponse.json({ error: "Choose a talent call sheet from this project." }, { status: 409 });
    }

    const schedule = await prisma.shootDaySchedule.create({
      data: {
        // PE seam: explicit tenantId on typed creates.
        tenantId: user.tenantId,
        projectId: body.projectId,
        scheduleDayId: body.scheduleDayId,
        title: body.title.trim(),
        notes: body.notes?.trim() || null,
        callSheetId: body.callSheetId || null,
        talentCallSheetId: body.talentCallSheetId || null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: "Created shoot day schedule",
        projectId: schedule.projectId,
      });
    } catch (activityError) {
      logError({ route: "POST /api/production/shoot-day-schedules (activity)" }, activityError);
    }

    return NextResponse.json(schedule, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = error.meta?.target;
      const fields = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
      if (fields.some((field) => field.includes("scheduleDayId"))) {
        return NextResponse.json({ error: "This shoot day already has a schedule. Refresh schedules, then open Day Schedule." }, { status: 409 });
      }
      if (fields.some((field) => field.includes("callSheetId"))) {
        return NextResponse.json({ error: "This call sheet is already attached to another day schedule. Choose a different sheet, or detach it from the other schedule first." }, { status: 409 });
      }
      if (fields.some((field) => field.includes("talentCallSheetId"))) {
        return NextResponse.json({ error: "This talent call sheet is already attached to another day schedule. Choose a different sheet, or detach it from the other schedule first." }, { status: 409 });
      }
    }
    logError({ route: "POST /api/production/shoot-day-schedules" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
