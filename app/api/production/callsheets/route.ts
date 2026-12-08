import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import {
  authorizeRequest,
  assertProjectTenant,
  assertRelationTenant,
  requireAdminUser,
} from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import { runAfter } from "@/lib/run-after";
import { findNearestHospital } from "@/lib/places/hospital-lookup";
import type { Prisma } from "@prisma/client";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");

    const where: Prisma.CallSheetWhereInput = {};
    if (projectId) {
      where.projectId = projectId;
    }

    const callSheets = await prisma.callSheet.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
        location: true,
        _count: { select: { crewCalls: true } },
      },
      orderBy: { shootDate: "desc" },
    });

    // PE seam: donor Project.title is Project.name here (module 3).
    return NextResponse.json(
      callSheets.map(({ project, ...rest }) => ({
        ...rest,
        project: { id: project.id, title: project.name },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/callsheets" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const body = await request.json();

    if (!body.projectId || typeof body.projectId !== "string") {
      return NextResponse.json(
        { error: "Project is required" },
        { status: 400 },
      );
    }
    const ownershipError = await assertProjectTenant(
      body.projectId,
      user.tenantId,
    );
    if (ownershipError) return ownershipError;
    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "add a call sheet",
    );
    if (closedError) return closedError;
    if (!body.shootDate) {
      return NextResponse.json(
        { error: "Shoot date is required" },
        { status: 400 },
      );
    }
    if (!body.callTime || typeof body.callTime !== "string") {
      return NextResponse.json(
        { error: "Call time is required" },
        { status: 400 },
      );
    }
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

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const scheduleDayId = body.scheduleDayId?.trim() || null;
    const deniedRelation = await assertRelationTenant(
      prisma.scheduleDay,
      scheduleDayId,
    );
    if (deniedRelation) return deniedRelation;
    if (
      scheduleDayId &&
      !(await prisma.scheduleDay.findFirst({
        where: { id: scheduleDayId, projectId: body.projectId },
        select: { id: true },
      }))
    ) {
      return NextResponse.json(
        { error: "Shoot day must belong to this project" },
        { status: 409 },
      );
    }

    const callSheet = await prisma.callSheet.create({
      data: {
        // tenantId set from session and re-stamped by Prisma extension as
        // defense-in-depth (extension's spread order overrides any value
        // in data so cross-tenant hardcodes can't slip through).
        tenantId: user.tenantId,
        projectId: body.projectId,
        shootDate: new Date(body.shootDate + "T12:00:00Z"),
        callTime: body.callTime.trim(),
        wrapTime: body.wrapTime?.trim() || null,
        locationName: body.locationName?.trim() || null,
        locationAddress: body.locationAddress?.trim() || null,
        locationId,
        parkingNotes: body.parkingNotes?.trim() || null,
        scheduleDayId,
        lunchTime: body.lunchTime?.trim() || null,
        hospitalName: body.hospitalName?.trim() || null,
        hospitalAddress: body.hospitalAddress?.trim() || null,
        hospitalPhone: body.hospitalPhone?.trim() || null,
        hospitalDistance: body.hospitalDistance?.trim() || null,
        weatherSummary: body.weatherSummary?.trim() || null,
        weatherTemp: body.weatherTemp?.trim() || null,
        sunrise: body.sunrise?.trim() || null,
        sunset: body.sunset?.trim() || null,
        generalNotes: body.generalNotes?.trim() || null,
        specialInstructions: body.specialInstructions?.trim() || null,
        status: body.status || "draft",
      },
      include: {
        project: { select: { id: true, name: true } },
        location: true,
      },
    });

    const dateStr = callSheet.shootDate.toISOString().split("T")[0];

    try {
      await logActivity({
        type: "created",
        description: `Created call sheet for ${dateStr}`,
        projectId: callSheet.projectId,
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/production/callsheets (activity)" },
        activityError,
      );
    }

    // PostHog: production funnel signal. Slicing by hasSchedule lets us see
    // how many call sheets are linked to a ScheduleDay vs. created orphaned.
    trackServerEvent(
      Events.CALLSHEET_CREATED,
      { distinctId: user.id, tenantId: user.tenantId },
      {
        projectId: callSheet.projectId,
        callSheetId: callSheet.id,
        hasSchedule: Boolean(callSheet.scheduleDayId),
        hasLocation: Boolean(callSheet.locationId || callSheet.locationName),
        userRole: user.role,
      },
    );

    // Auto-resolve nearest hospital when a call sheet is created with a
    // locationAddress and no manually supplied hospital. Producers should
    // not have to click "find hospital" on every shoot day; the safety block
    // is data we have the inputs for the moment the sheet exists.
    // Fire-and-forget via runAfter so the create response is not blocked
    // on a Google Places round-trip; failures are swallowed and logged.
    if (callSheet.locationAddress && !callSheet.hospitalName) {
      runAfter(async () => {
        try {
          const result = await findNearestHospital(callSheet.locationAddress!);
          if (!result.ok) return;
          await prisma.callSheet.update({
            where: { id: callSheet.id },
            data: {
              hospitalName: result.hospital.name,
              hospitalAddress: result.hospital.address,
              hospitalPhone: result.hospital.phone,
              hospitalDistance: result.hospital.distance,
            },
          });
        } catch (e) {
          logError(
            {
              route: "POST /api/production/callsheets (hospital auto-resolve)",
            },
            e,
          );
        }
      });
    }

    // PE seam: donor Project.title is Project.name here (module 3).
    const { project, ...rest } = callSheet;
    return NextResponse.json(
      { ...rest, project: { id: project.id, title: project.name } },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/callsheets" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
