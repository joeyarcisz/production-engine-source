import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const talentCallSheet = await prisma.talentCallSheet.findFirst({
      where: { id },
      include: {
        location: true,
        project: { select: { id: true, name: true } },
        talentCalls: {
          orderBy: { callTime: "asc" },
          include: {
            castMember: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                instagramHandle: true,
                influencerTier: true,
                followerCount: true,
                photoUrl: true,
              },
            },
          },
        },
      },
    });

    if (!talentCallSheet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({
      ...talentCallSheet,
      // PE seam: donor Project.title is Project.name here (module 3).
      project: {
        id: talentCallSheet.project.id,
        title: talentCallSheet.project.name,
      },
    });
  } catch (error) {
    logError({ route: "GET /api/production/talent-callsheets/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function PATCH_inner(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const body = await request.json();

    const existing = await prisma.talentCallSheet.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.shootDate !== undefined)
      data.shootDate = new Date(body.shootDate + "T12:00:00Z");
    if ("generalCallTime" in body) {
      const trimmedGCT = body.generalCallTime?.trim();
      if (!trimmedGCT)
        return NextResponse.json(
          { error: "General call time is required" },
          { status: 400 },
        );
      data.generalCallTime = trimmedGCT;
    }
    if (body.wrapTime !== undefined)
      data.wrapTime = body.wrapTime?.trim() || null;
    if (body.locationName !== undefined)
      data.locationName = body.locationName?.trim() || null;
    if (body.locationAddress !== undefined)
      data.locationAddress = body.locationAddress?.trim() || null;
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
    if (body.talentEntrance !== undefined)
      data.talentEntrance = body.talentEntrance?.trim() || null;
    if (body.parkingNotes !== undefined)
      data.parkingNotes = body.parkingNotes?.trim() || null;
    if (body.holdingLocation !== undefined)
      data.holdingLocation = body.holdingLocation?.trim() || null;
    if (body.mealInfo !== undefined)
      data.mealInfo = body.mealInfo?.trim() || null;
    if (body.wardrobeNotes !== undefined)
      data.wardrobeNotes = body.wardrobeNotes?.trim() || null;
    if (body.generalNotes !== undefined)
      data.generalNotes = body.generalNotes?.trim() || null;
    if (body.specialInstructions !== undefined)
      data.specialInstructions = body.specialInstructions?.trim() || null;
    if (body.weatherSummary !== undefined)
      data.weatherSummary = body.weatherSummary?.trim() || null;
    if (body.weatherTemp !== undefined)
      data.weatherTemp = body.weatherTemp?.trim() || null;
    if (body.sunrise !== undefined) data.sunrise = body.sunrise?.trim() || null;
    if (body.sunset !== undefined) data.sunset = body.sunset?.trim() || null;
    if (body.hospitalName !== undefined)
      data.hospitalName = body.hospitalName?.trim() || null;
    if (body.hospitalAddress !== undefined)
      data.hospitalAddress = body.hospitalAddress?.trim() || null;
    if (body.hospitalPhone !== undefined)
      data.hospitalPhone = body.hospitalPhone?.trim() || null;
    if (body.hospitalDistance !== undefined)
      data.hospitalDistance = body.hospitalDistance?.trim() || null;
    if (body.wifiNetwork !== undefined)
      data.wifiNetwork = body.wifiNetwork?.trim() || null;
    if (body.wifiPassword !== undefined)
      data.wifiPassword = body.wifiPassword?.trim() || null;
    if (body.fileTransferMethod !== undefined)
      data.fileTransferMethod = body.fileTransferMethod?.trim() || null;
    if (body.fileTransferLink !== undefined)
      data.fileTransferLink = body.fileTransferLink?.trim() || null;
    if (body.brandRepName !== undefined)
      data.brandRepName = body.brandRepName?.trim() || null;
    if (body.brandRepPhone !== undefined)
      data.brandRepPhone = body.brandRepPhone?.trim() || null;
    if (body.socialCoordinatorName !== undefined)
      data.socialCoordinatorName = body.socialCoordinatorName?.trim() || null;
    if (body.socialCoordinatorPhone !== undefined)
      data.socialCoordinatorPhone = body.socialCoordinatorPhone?.trim() || null;
    if (body.complianceContactName !== undefined)
      data.complianceContactName = body.complianceContactName?.trim() || null;
    if (body.complianceContactPhone !== undefined)
      data.complianceContactPhone = body.complianceContactPhone?.trim() || null;
    if (body.embargoNotes !== undefined)
      data.embargoNotes = body.embargoNotes?.trim() || null;
    if (body.approvedHashtags !== undefined)
      data.approvedHashtags = body.approvedHashtags?.trim() || null;
    if (body.postingProtocol !== undefined)
      data.postingProtocol = body.postingProtocol?.trim() || null;
    if (body.productStagingLead !== undefined)
      data.productStagingLead = body.productStagingLead?.trim() || null;
    if (body.status !== undefined) data.status = body.status;

    const talentCallSheet = await prisma.talentCallSheet.update({
      where: { id },
      data,
      include: {
        location: true,
        project: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({
      ...talentCallSheet,
      // PE seam: donor Project.title is Project.name here (module 3).
      project: {
        id: talentCallSheet.project.id,
        title: talentCallSheet.project.name,
      },
    });
  } catch (error) {
    logError({ route: "PATCH /api/production/talent-callsheets/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const existing = await prisma.talentCallSheet.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.talentCallSheet.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/talent-callsheets/[id]" }, error);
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
