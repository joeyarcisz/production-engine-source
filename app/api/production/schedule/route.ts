import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse, after } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { plannedDayCost } from "@/lib/schedule-day-cost";
import { syncScheduleDayToCalendar } from "@/lib/schedule-calendar-sync";
import { emitScheduleDay } from "@/lib/api-v1/webhook-payloads";
import type { Prisma } from "@prisma/client";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const includeConflicts = searchParams.get("includeConflicts") === "true";

    const where: Prisma.ScheduleDayWhereInput = {};
    if (projectId) {
      where.projectId = projectId;
    } else {
      where.project = { deletedAt: null };
    }
    if (startDate || endDate) {
      where.date = {};
      // Append T12:00:00Z to bare date strings so US-Central doesn't drop
      // a day. Matches the POST handler's pattern (line 142): bare
      // `new Date("2026-05-08")` parses as UTC midnight, which is the
      // previous day in any timezone west of UTC.
      if (startDate) where.date.gte = new Date(startDate + "T12:00:00Z");
      if (endDate) where.date.lte = new Date(endDate + "T12:00:00Z");
    }

    const scheduleDaysRaw = await prisma.scheduleDay.findMany({
      where,
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true, color: true } },
        location: true,
        _count: {
          select: {
            crewAssignments: true,
            equipmentAssignments: true,
          },
        },
        // Pulled only to compute the planning-cost rollup below. The raw arrays
        // are stripped before returning so the wire format stays one scalar per day.
        // PE seam (C2): twin columns are integer cents.
        crewAssignments: { select: { rateCents: true } },
        equipmentAssignments: {
          select: { dailyRateCents: true, quantity: true },
        },
      },
      orderBy: { date: "asc" },
    });

    // Attach planning cost as a derived scalar, drop the raw arrays.
    // PE seam (C2): cents -> dollars exactly once at this boundary before the
    // donor-shape cost helper runs.
    const scheduleDays = scheduleDaysRaw.map(
      ({ crewAssignments, equipmentAssignments, project, ...rest }) => ({
        ...rest,
        project: { id: project.id, title: project.name, color: project.color },
        plannedDayCost: plannedDayCost(
          crewAssignments.map((c) => ({
            rate: c.rateCents === null ? null : c.rateCents / 100,
          })),
          equipmentAssignments.map((e) => ({
            dailyRate:
              e.dailyRateCents === null ? null : e.dailyRateCents / 100,
            quantity: e.quantity,
          })),
        ),
      }),
    );

    if (!includeConflicts) {
      return NextResponse.json(scheduleDays);
    }

    // Compute crew conflicts: find crew members booked on 2+ projects same day
    const scheduleDayIds = scheduleDays.map((sd) => sd.id);

    const crewAssignments =
      scheduleDayIds.length > 0
        ? await prisma.scheduleCrewAssignment.findMany({
            where: {
              scheduleDayId: { in: scheduleDayIds },
              crewMemberId: { not: null },
            },
            include: {
              scheduleDay: {
                // PE seam: donor Project.title is Project.name here (module 3).
                select: {
                  date: true,
                  projectId: true,
                  project: { select: { name: true } },
                },
              },
              crewMember: { select: { name: true } },
            },
          })
        : [];

    // Group by crewMemberId + date
    const crewByDateMap = new Map<
      string,
      {
        crewMemberId: string;
        crewMemberName: string;
        projects: Set<string>;
      }
    >();

    for (const ca of crewAssignments) {
      if (!ca.crewMemberId || !ca.crewMember) continue;
      const dateKey = new Date(ca.scheduleDay.date).toISOString().split("T")[0];
      const mapKey = `${ca.crewMemberId}|${dateKey}`;

      if (!crewByDateMap.has(mapKey)) {
        crewByDateMap.set(mapKey, {
          crewMemberId: ca.crewMemberId,
          crewMemberName: ca.crewMember.name,
          projects: new Set(),
        });
      }
      crewByDateMap.get(mapKey)!.projects.add(ca.scheduleDay.project.name);
    }

    // Build conflicts: only entries with 2+ projects
    const conflicts: Record<
      string,
      { crewMemberId: string; crewMemberName: string; projects: string[] }[]
    > = {};

    for (const [mapKey, entry] of crewByDateMap.entries()) {
      if (entry.projects.size < 2) continue;
      const dateKey = mapKey.split("|")[1];
      if (!conflicts[dateKey]) conflicts[dateKey] = [];
      conflicts[dateKey].push({
        crewMemberId: entry.crewMemberId,
        crewMemberName: entry.crewMemberName,
        projects: [...entry.projects],
      });
    }

    return NextResponse.json({ scheduleDays, conflicts });
  } catch (error) {
    logError({ route: "GET /api/production/schedule" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = await request.json();

    if (!body.projectId || typeof body.projectId !== "string") {
      return NextResponse.json(
        { error: "Project is required" },
        { status: 400 },
      );
    }
    if (!body.date) {
      return NextResponse.json({ error: "Date is required" }, { status: 400 });
    }
    if (!body.startTime || typeof body.startTime !== "string") {
      return NextResponse.json(
        { error: "Start time is required" },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    // Was a local `project.deletedAt !== null` check returning 400. Same rule,
    // one predicate, and a 409 like the other three create routes, plus a
    // message that names the way out instead of only the wall.
    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "add a shoot day",
    );
    if (closedError) return closedError;
    const locationId =
      typeof body.locationId === "string" && body.locationId.trim()
        ? body.locationId.trim()
        : null;
    if (
      locationId &&
      !(await prisma.projectLocation.findFirst({
        where: { projectId: body.projectId, locationId },
        select: { id: true },
      }))
    ) {
      return NextResponse.json(
        { error: "Location must be linked to this project" },
        { status: 409 },
      );
    }

    // schedule_day_created is queued in the same transaction as the day.
    const scheduleDay = await prisma.$transaction(async (tx) => {
      const created = await tx.scheduleDay.create({
        data: {
          tenantId: project.tenantId,
          projectId: body.projectId,
          date: new Date(body.date + "T12:00:00Z"),
          startTime: body.startTime.trim(),
          wrapTime: body.wrapTime?.trim() || null,
          locationName: body.locationName?.trim() || null,
          locationAddress: body.locationAddress?.trim() || null,
          locationId,
          notes: body.notes?.trim() || null,
          sortOrder: body.sortOrder != null ? Number(body.sortOrder) : 0,
        },
        include: {
          project: { select: { id: true, name: true } },
          location: true,
        },
      });
      await emitScheduleDay(tx, "schedule_day_created", created.id);
      return created;
    });

    // Silent mirror to the tenant's connected Google Calendar (Phase 3 of
    // MCP federation). Runs after the response is sent so the producer's
    // create returns instantly even if Google is slow.
    after(async () => {
      await syncScheduleDayToCalendar(scheduleDay.tenantId, scheduleDay.id);
    });

    // PE seam: donor Project.title re-exposed at the boundary.
    return NextResponse.json(
      {
        ...scheduleDay,
        project: {
          id: scheduleDay.project.id,
          title: scheduleDay.project.name,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/schedule" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
