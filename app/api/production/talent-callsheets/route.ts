import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import {
  authorizeRequest,
  assertProjectTenant,
  requireAdminUser,
} from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import type { Prisma } from "@prisma/client";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");

    const where: Prisma.TalentCallSheetWhereInput = {};
    if (projectId) {
      where.projectId = projectId;
    }

    const talentCallSheets = await prisma.talentCallSheet.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
        _count: { select: { talentCalls: true } },
      },
      orderBy: { shootDate: "desc" },
    });

    return NextResponse.json(
      talentCallSheets.map((tcs) => ({
        ...tcs,
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { id: tcs.project.id, title: tcs.project.name },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/talent-callsheets" }, error);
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
      "add a talent call sheet",
    );
    if (closedError) return closedError;

    let shootDate: string = body.shootDate;
    let generalCallTime: string = body.generalCallTime;
    let locationName: string | null = body.locationName?.trim() || null;
    let locationAddress: string | null = body.locationAddress?.trim() || null;

    // Pre-fill from scheduleDayId if provided
    if (body.scheduleDayId) {
      const scheduleDay = await prisma.scheduleDay.findFirst({
        where: { id: body.scheduleDayId },
      });
      if (scheduleDay) {
        shootDate = scheduleDay.date.toISOString().split("T")[0];
        generalCallTime = scheduleDay.startTime;
        locationName = scheduleDay.locationName ?? locationName;
        locationAddress = scheduleDay.locationAddress ?? locationAddress;
      }
    }

    if (!shootDate) {
      return NextResponse.json(
        { error: "Shoot date is required" },
        { status: 400 },
      );
    }
    if (!generalCallTime || typeof generalCallTime !== "string") {
      return NextResponse.json(
        { error: "General call time is required" },
        { status: 400 },
      );
    }

    const talentCallSheet = await prisma.talentCallSheet.create({
      data: {
        tenantId: user.tenantId,
        projectId: body.projectId,
        scheduleDayId: body.scheduleDayId?.trim() || null,
        shootDate: new Date(shootDate + "T12:00:00Z"),
        generalCallTime: generalCallTime.trim(),
        wrapTime: body.wrapTime?.trim() || null,
        locationName,
        locationAddress,
        talentEntrance: body.talentEntrance?.trim() || null,
        parkingNotes: body.parkingNotes?.trim() || null,
        holdingLocation: body.holdingLocation?.trim() || null,
        mealInfo: body.mealInfo?.trim() || null,
        wardrobeNotes: body.wardrobeNotes?.trim() || null,
        generalNotes: body.generalNotes?.trim() || null,
        specialInstructions: body.specialInstructions?.trim() || null,
        weatherSummary: body.weatherSummary?.trim() || null,
        weatherTemp: body.weatherTemp?.trim() || null,
        sunrise: body.sunrise?.trim() || null,
        sunset: body.sunset?.trim() || null,
        hospitalName: body.hospitalName?.trim() || null,
        hospitalAddress: body.hospitalAddress?.trim() || null,
        hospitalPhone: body.hospitalPhone?.trim() || null,
        hospitalDistance: body.hospitalDistance?.trim() || null,
        wifiNetwork: body.wifiNetwork?.trim() || null,
        wifiPassword: body.wifiPassword?.trim() || null,
        fileTransferMethod: body.fileTransferMethod?.trim() || null,
        fileTransferLink: body.fileTransferLink?.trim() || null,
        brandRepName: body.brandRepName?.trim() || null,
        brandRepPhone: body.brandRepPhone?.trim() || null,
        socialCoordinatorName: body.socialCoordinatorName?.trim() || null,
        socialCoordinatorPhone: body.socialCoordinatorPhone?.trim() || null,
        complianceContactName: body.complianceContactName?.trim() || null,
        complianceContactPhone: body.complianceContactPhone?.trim() || null,
        embargoNotes: body.embargoNotes?.trim() || null,
        approvedHashtags: body.approvedHashtags?.trim() || null,
        postingProtocol: body.postingProtocol?.trim() || null,
        productStagingLead: body.productStagingLead?.trim() || null,
        status: body.status || "draft",
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: "Created talent call sheet",
        projectId: talentCallSheet.projectId,
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/production/talent-callsheets (activity)" },
        activityError,
      );
    }

    return NextResponse.json(
      {
        ...talentCallSheet,
        // PE seam: donor Project.title is Project.name here (module 3).
        project: {
          id: talentCallSheet.project.id,
          title: talentCallSheet.project.name,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/talent-callsheets" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
