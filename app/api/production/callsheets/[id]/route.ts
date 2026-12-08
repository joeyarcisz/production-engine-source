import { inheritedCallSheetCrew, INHERITED_CALL_SHEET_CREW_SELECT } from "@/lib/call-sheet-editor-roster";
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse, after } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { propagateCallSheetAnchorToScheduleDay } from "@/lib/shoot-day";
import { syncScheduleDayToCalendar } from "@/lib/schedule-calendar-sync";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      include: {
        location: true,
        project: {
          select: {
            id: true,
            name: true,
            clientName: true,
            producer: true,
            director: true,
            agency: true,
            projectCrew: { select: INHERITED_CALL_SHEET_CREW_SELECT },
          },
        },
        scheduleDay: { select: { crewAssignments: { select: { ...INHERITED_CALL_SHEET_CREW_SELECT, callTime: true } } } },
        crewCalls: {
          orderBy: { callTime: "asc" },
          include: {
            crewMember: {
              select: { id: true, name: true, email: true, phone: true },
            },
          },
        },
      },
    });

    if (!callSheet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // PE seam: donor Project.title is Project.name here (module 3).
    const { project, scheduleDay, ...rest } = callSheet;
    const { name: projectName, projectCrew, ...projectRest } = project;
    return NextResponse.json({
      ...rest,
      inheritedCrew: inheritedCallSheetCrew({ project: { projectCrew }, scheduleDay }),
      project: { ...projectRest, title: projectName },
    });
  } catch (error) {
    logError({ route: "GET /api/production/callsheets/[id]" }, error);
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

    const existing = await prisma.callSheet.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(existing.projectId, "edit this call sheet");
    if (closedError) return closedError;

    const data: Record<string, unknown> = {};
    if (body.shootDate !== undefined)
      data.shootDate = new Date(body.shootDate + "T12:00:00Z");
    if (body.callTime !== undefined) data.callTime = body.callTime.trim();
    if (body.wrapTime !== undefined)
      data.wrapTime = body.wrapTime?.trim() || null;
    if (body.locationName !== undefined)
      data.locationName = body.locationName?.trim() || null;
    if (body.locationAddress !== undefined)
      data.locationAddress = body.locationAddress?.trim() || null;
    if (body.parkingNotes !== undefined)
      data.parkingNotes = body.parkingNotes?.trim() || null;
    if (body.hospitalName !== undefined)
      data.hospitalName = body.hospitalName?.trim() || null;
    if (body.hospitalAddress !== undefined)
      data.hospitalAddress = body.hospitalAddress?.trim() || null;
    if (body.hospitalPhone !== undefined)
      data.hospitalPhone = body.hospitalPhone?.trim() || null;
    if (body.hospitalDistance !== undefined)
      data.hospitalDistance = body.hospitalDistance?.trim() || null;
    if (body.weatherSummary !== undefined)
      data.weatherSummary = body.weatherSummary?.trim() || null;
    if (body.weatherTemp !== undefined)
      data.weatherTemp = body.weatherTemp?.trim() || null;
    if (body.sunrise !== undefined) data.sunrise = body.sunrise?.trim() || null;
    if (body.sunset !== undefined) data.sunset = body.sunset?.trim() || null;
    if (body.generalNotes !== undefined)
      data.generalNotes = body.generalNotes?.trim() || null;
    if (body.specialInstructions !== undefined)
      data.specialInstructions = body.specialInstructions?.trim() || null;
    if (body.status !== undefined) data.status = body.status;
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
    if (body.lunchTime !== undefined)
      data.lunchTime = body.lunchTime?.trim() || null;
    // Phase 2 Call Sheet Editor PR E: equipment notes columns.
    if (body.equipmentCamera !== undefined)
      data.equipmentCamera = body.equipmentCamera?.trim() || null;
    if (body.equipmentLighting !== undefined)
      data.equipmentLighting = body.equipmentLighting?.trim() || null;
    if (body.equipmentGrip !== undefined)
      data.equipmentGrip = body.equipmentGrip?.trim() || null;
    if (body.equipmentSpecialty !== undefined)
      data.equipmentSpecialty = body.equipmentSpecialty?.trim() || null;
    if (body.equipmentArriving !== undefined)
      data.equipmentArriving = body.equipmentArriving?.trim() || null;
    if (body.equipmentReturning !== undefined)
      data.equipmentReturning = body.equipmentReturning?.trim() || null;
    if (body.equipmentNotes !== undefined)
      data.equipmentNotes = body.equipmentNotes?.trim() || null;
    // Phase 2 Call Sheet Editor PR F: 3-period weather columns (morning + evening; midday rides on weatherSummary/weatherTemp).
    if (body.weatherMorningSummary !== undefined)
      data.weatherMorningSummary = body.weatherMorningSummary?.trim() || null;
    if (body.weatherMorningTemp !== undefined)
      data.weatherMorningTemp = body.weatherMorningTemp?.trim() || null;
    if (body.weatherEveningSummary !== undefined)
      data.weatherEveningSummary = body.weatherEveningSummary?.trim() || null;
    if (body.weatherEveningTemp !== undefined)
      data.weatherEveningTemp = body.weatherEveningTemp?.trim() || null;

    const callSheet = await prisma.callSheet.update({
      where: { id },
      data,
      include: {
        location: true,
        project: { select: { id: true, name: true } },
        crewCalls: {
          orderBy: { callTime: "asc" },
        },
      },
    });

    // Propagate anchor-field changes to the linked ScheduleDay so the two
    // don't drift. See lib/shoot-day.ts for the sync contract.
    try {
      await propagateCallSheetAnchorToScheduleDay(id, {
        shootDate: data.shootDate as Date | undefined,
        callTime: data.callTime as string | undefined,
        wrapTime: data.wrapTime as string | null | undefined,
        locationName: data.locationName as string | null | undefined,
        locationAddress: data.locationAddress as string | null | undefined,
        locationId: data.locationId as string | null | undefined,
      });
    } catch (syncError) {
      logError(
        { route: "PATCH /api/production/callsheets/[id] (shoot-day sync)" },
        syncError,
      );
    }

    if (existing.scheduleDayId) {
      const scheduleDayId = existing.scheduleDayId;
      after(async () => {
        await syncScheduleDayToCalendar(existing.tenantId, scheduleDayId);
      });
    }

    try {
      await logActivity({
        type: "updated",
        description: "Updated call sheet",
        projectId: existing.projectId,
      });
    } catch (activityError) {
      logError(
        { route: "PATCH /api/production/callsheets/[id] (activity)" },
        activityError,
      );
    }

    // PE seam: donor Project.title is Project.name here (module 3).
    const { project, ...rest } = callSheet;
    return NextResponse.json({
      ...rest,
      project: { id: project.id, title: project.name },
    });
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]" }, error);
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
    const existing = await prisma.callSheet.findFirst({
      where: { id },
      select: { projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(existing.projectId, "delete this call sheet");
    if (closedError) return closedError;
    await prisma.callSheet.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted call sheet",
        projectId: existing.projectId,
        metadata: { action: "delete" },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/production/callsheets/[id] (activity)" },
        activityError,
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
