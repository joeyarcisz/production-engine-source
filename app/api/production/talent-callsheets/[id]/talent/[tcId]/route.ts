import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  context: { params: Promise<{ id: string; tcId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { tcId } = await context.params;
    const body = await request.json();

    const existing = await prisma.talentCall.findFirst({ where: { id: tcId } });
    if (!existing) {
      return NextResponse.json({ error: "Talent call not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if ("name" in body) {
      const trimmedName = body.name?.trim();
      if (!trimmedName) return NextResponse.json({ error: "Name is required" }, { status: 400 });
      data.name = trimmedName;
    }
    if (body.characterName !== undefined) data.characterName = body.characterName?.trim() || null;
    if (body.roleType !== undefined) data.roleType = body.roleType || null;
    if ("callTime" in body) {
      const trimmedCallTime = body.callTime?.trim();
      if (!trimmedCallTime) return NextResponse.json({ error: "Call time is required" }, { status: 400 });
      data.callTime = trimmedCallTime;
    }
    if (body.hmuTime !== undefined) data.hmuTime = body.hmuTime?.trim() || null;
    if (body.wardrobeTime !== undefined) data.wardrobeTime = body.wardrobeTime?.trim() || null;
    if (body.onSetTime !== undefined) data.onSetTime = body.onSetTime?.trim() || null;
    if (body.scenes !== undefined) data.scenes = body.scenes?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.onSetLiaison !== undefined) data.onSetLiaison = body.onSetLiaison?.trim() || null;
    if (body.onSetLiaisonPhone !== undefined) data.onSetLiaisonPhone = body.onSetLiaisonPhone?.trim() || null;
    if (body.talentCrewNotes !== undefined) data.talentCrewNotes = body.talentCrewNotes?.trim() || null;
    if (body.contentCaptureStart !== undefined) data.contentCaptureStart = body.contentCaptureStart?.trim() || null;
    if (body.contentCaptureEnd !== undefined) data.contentCaptureEnd = body.contentCaptureEnd?.trim() || null;
    if (body.contentCaptureLocation !== undefined) data.contentCaptureLocation = body.contentCaptureLocation?.trim() || null;
    if (body.contentCaptureCrewSupport !== undefined) data.contentCaptureCrewSupport = body.contentCaptureCrewSupport?.trim() || null;
    if (body.contentCaptureNotes !== undefined) data.contentCaptureNotes = body.contentCaptureNotes?.trim() || null;
    if (body.realTimePostingAllowed !== undefined) data.realTimePostingAllowed = body.realTimePostingAllowed;
    if (body.draftSubmissionDeadline !== undefined) data.draftSubmissionDeadline = body.draftSubmissionDeadline?.trim() || null;
    if (body.castMemberId !== undefined) data.castMemberId = body.castMemberId || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.castMember, body.castMemberId || null);
    if (deniedRelation) return deniedRelation;

    const talentCall = await prisma.talentCall.update({
      where: { id: tcId },
      data,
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
    });

    return NextResponse.json(talentCall);
  } catch (error) {
    logError({ route: "PATCH /api/production/talent-callsheets/[id]/talent/[tcId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  context: { params: Promise<{ id: string; tcId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { tcId } = await context.params;

    const existing = await prisma.talentCall.findFirst({ where: { id: tcId } });
    if (!existing) {
      return NextResponse.json({ error: "Talent call not found" }, { status: 404 });
    }

    await prisma.talentCall.delete({ where: { id: tcId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/talent-callsheets/[id]/talent/[tcId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
