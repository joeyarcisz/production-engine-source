import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse, after } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { syncShootDay } from "@/lib/shoot-day";
import { emitScheduleDay } from "@/lib/api-v1/webhook-payloads";
import {
  removeScheduleDayFromCalendar,
  syncScheduleDayToCalendar,
} from "@/lib/schedule-calendar-sync";

/**
 * PE seam (C2): DB money is integer cents; the donor wire format is dollars
 * (`rate`, `dailyRate`). Converted exactly once at this boundary.
 * PE seam: donor Project.title is Project.name in the twin.
 */
function scheduleDayDonorShape<
  T extends {
    project: { id: string; name: string; color: string | null };
    crewAssignments: Array<
      { rateCents: number | null } & Record<string, unknown>
    >;
    equipmentAssignments: Array<
      { dailyRateCents: number | null } & Record<string, unknown>
    >;
  },
>(day: T) {
  return {
    ...day,
    project: {
      id: day.project.id,
      title: day.project.name,
      color: day.project.color,
    },
    crewAssignments: day.crewAssignments.map(({ rateCents, ...rest }) => ({
      ...rest,
      rate: rateCents === null ? null : rateCents / 100,
    })),
    equipmentAssignments: day.equipmentAssignments.map(
      ({ dailyRateCents, ...rest }) => ({
        ...rest,
        dailyRate: dailyRateCents === null ? null : dailyRateCents / 100,
      }),
    ),
  };
}

const dayInclude = {
  location: true,
  project: { select: { id: true, name: true, color: true } },
  crewAssignments: {
    orderBy: { callTime: "asc" as const },
    include: {
      crewMember: { select: { id: true, name: true, role: true } },
    },
  },
  equipmentAssignments: {
    orderBy: { itemName: "asc" as const },
  },
};

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const scheduleDay = await prisma.scheduleDay.findFirst({
      where: { id },
      include: dayInclude,
    });

    if (!scheduleDay) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(scheduleDayDonorShape(scheduleDay));
  } catch (error) {
    logError({ route: "GET /api/production/schedule/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const existing = await prisma.scheduleDay.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.date !== undefined) data.date = new Date(body.date + "T12:00:00Z");
    if (body.startTime !== undefined) data.startTime = body.startTime.trim();
    if (body.wrapTime !== undefined)
      data.wrapTime = body.wrapTime?.trim() || null;
    if (body.locationName !== undefined)
      data.locationName = body.locationName?.trim() || null;
    if (body.locationAddress !== undefined)
      data.locationAddress = body.locationAddress?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.sortOrder !== undefined) data.sortOrder = Number(body.sortOrder);
    if (body.locationId !== undefined) {
      const locationId =
        typeof body.locationId === "string" && body.locationId.trim()
          ? body.locationId.trim()
          : null;
      if (
        locationId &&
        !(await prisma.projectLocation.findFirst({
          where: { projectId: existing.projectId, locationId },
          select: { id: true },
        }))
      ) {
        return NextResponse.json(
          { error: "Location must be linked to this project" },
          { status: 409 },
        );
      }
      data.locationId = locationId;
    }
    if (body.projectId !== undefined) {
      // Reparenting a schedule day: without this a caller could move the row
      // into ANOTHER tenant's project by id.
      const denied = await assertRelationTenant(prisma.project, body.projectId);
      if (denied) return denied;
      data.projectId = body.projectId;
    }
    if (body.holdStatus !== undefined) {
      const allowed = [
        "pencil",
        "first_hold",
        "second_hold",
        "confirmed",
        "released",
      ] as const;
      if (!allowed.includes(body.holdStatus)) {
        return NextResponse.json(
          { error: "Invalid holdStatus" },
          { status: 400 },
        );
      }
      data.holdStatus = body.holdStatus;
    }

    // schedule_day_updated is queued in the same transaction as the change.
    const scheduleDay = await prisma.$transaction(async (tx) => {
      const updated = await tx.scheduleDay.update({
        where: { id },
        data,
        include: dayInclude,
      });
      await emitScheduleDay(tx, "schedule_day_updated", id);
      return updated;
    });

    // Propagate anchor-field changes to the linked CallSheet (if any) so
    // date/time/location don't drift between the two sides.
    try {
      await syncShootDay(id);
    } catch (syncError) {
      logError(
        { route: "PATCH /api/production/schedule/[id] (shoot-day sync)" },
        syncError,
      );
    }

    // Mirror the change to the tenant's connected Google Calendar (Phase 3
    // of MCP federation). Picks create-vs-update from `calendarEventId`.
    // Off the critical path so the producer's response isn't blocked on
    // Google's API latency.
    after(async () => {
      await syncScheduleDayToCalendar(scheduleDay.tenantId, scheduleDay.id);
    });

    return NextResponse.json(scheduleDayDonorShape(scheduleDay));
  } catch (error) {
    logError({ route: "PATCH /api/production/schedule/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    // Capture tenantId + calendarEventId BEFORE deleting so the background
    // Calendar mirror has what it needs after the row is gone.
    const existing = await prisma.scheduleDay.findFirst({
      where: { id },
      select: { tenantId: true, calendarEventId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    await prisma.scheduleDay.delete({ where: { id } });

    if (existing.calendarEventId) {
      const tenantId = existing.tenantId;
      const calendarEventId = existing.calendarEventId;
      after(async () => {
        await removeScheduleDayFromCalendar(tenantId, calendarEventId);
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/schedule/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
