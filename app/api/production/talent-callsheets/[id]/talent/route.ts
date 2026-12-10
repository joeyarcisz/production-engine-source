import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import type { RoleType } from "@prisma/client";

async function POST_inner(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const body = await request.json();

    const callSheet = await prisma.talentCallSheet.findFirst({ where: { id } });
    if (!callSheet) {
      return NextResponse.json({ error: "Talent call sheet not found" }, { status: 404 });
    }

    const entries = Array.isArray(body) ? body : [body];

    for (const entry of entries) {
      if (!entry.name || typeof entry.name !== "string" || !entry.name.trim()) {
        return NextResponse.json({ error: "Name is required for all entries" }, { status: 400 });
      }
      if (!entry.callTime || typeof entry.callTime !== "string") {
        return NextResponse.json({ error: "Call time is required for all entries" }, { status: 400 });
      }
      if (entry.castMemberId != null && entry.castMemberId !== "" && typeof entry.castMemberId !== "string") {
        return NextResponse.json({ error: "castMemberId must be a string" }, { status: 400 });
      }
    }

    // Every linked cast member must belong to this workspace, checked for all
    // entries before any is created: the response includes the cast member's
    // contact details, so an id from another workspace would read them out.
    const deniedCastMember = await assertRelationTenants(
      entries.map((entry) => [prisma.castMember, (entry.castMemberId as string | undefined) || null] as const),
    );
    if (deniedCastMember) return deniedCastMember;

    const buildData = (entry: Record<string, unknown>) => ({
      tenantId: requireTenant().tenantId,
      talentCallSheetId: id,
      castMemberId: (entry.castMemberId as string) || null,
      name: (entry.name as string).trim(),
      characterName: (entry.characterName as string | undefined)?.trim() || null,
      roleType: ((entry.roleType as string | undefined) || null) as RoleType | null,
      callTime: (entry.callTime as string).trim(),
      hmuTime: (entry.hmuTime as string | undefined)?.trim() || null,
      wardrobeTime: (entry.wardrobeTime as string | undefined)?.trim() || null,
      onSetTime: (entry.onSetTime as string | undefined)?.trim() || null,
      scenes: (entry.scenes as string | undefined)?.trim() || null,
      notes: (entry.notes as string | undefined)?.trim() || null,
      onSetLiaison: (entry.onSetLiaison as string | undefined)?.trim() || null,
      onSetLiaisonPhone: (entry.onSetLiaisonPhone as string | undefined)?.trim() || null,
      talentCrewNotes: (entry.talentCrewNotes as string | undefined)?.trim() || null,
      contentCaptureStart: (entry.contentCaptureStart as string | undefined)?.trim() || null,
      contentCaptureEnd: (entry.contentCaptureEnd as string | undefined)?.trim() || null,
      contentCaptureLocation: (entry.contentCaptureLocation as string | undefined)?.trim() || null,
      contentCaptureCrewSupport: (entry.contentCaptureCrewSupport as string | undefined)?.trim() || null,
      contentCaptureNotes: (entry.contentCaptureNotes as string | undefined)?.trim() || null,
      realTimePostingAllowed: (entry.realTimePostingAllowed as boolean | undefined) ?? false,
      draftSubmissionDeadline: (entry.draftSubmissionDeadline as string | undefined)?.trim() || null,
    });

    const castMemberInclude = {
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
    };

    if (entries.length === 1) {
      const talentCall = await prisma.talentCall.create({
        data: buildData(entries[0]),
        include: castMemberInclude,
      });
      return NextResponse.json(talentCall, { status: 201 });
    }

    const talentCalls = await prisma.$transaction(
      entries.map((entry) =>
        prisma.talentCall.create({ data: buildData(entry), include: castMemberInclude })
      )
    );

    return NextResponse.json(talentCalls, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/talent-callsheets/[id]/talent" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
