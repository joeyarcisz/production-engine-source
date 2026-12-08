import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

async function POST_inner(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const talentCallSheet = await prisma.talentCallSheet.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });

    if (!talentCallSheet) {
      return NextResponse.json({ error: "Talent call sheet not found" }, { status: 404 });
    }

    const projectCast = await prisma.projectCast.findMany({
      where: { projectId: talentCallSheet.projectId },
      include: { castMember: { select: { name: true } } },
    });

    const existingCalls = await prisma.talentCall.findMany({
      where: { talentCallSheetId: id },
      select: { castMemberId: true },
    });

    const existingCastMemberIds = new Set(
      existingCalls.map((c) => c.castMemberId).filter(Boolean)
    );

    const newCast = projectCast.filter(
      (pc) => !existingCastMemberIds.has(pc.castMemberId)
    );

    if (newCast.length === 0) {
      return NextResponse.json({
        imported: 0,
        skipped: projectCast.length,
        message: "All project cast already on talent call sheet",
      });
    }

    await prisma.talentCall.createMany({
      data: newCast.map((pc) => ({
        tenantId: requireTenant().tenantId,
        talentCallSheetId: id,
        castMemberId: pc.castMemberId,
        name: pc.castMember.name,
        characterName: pc.characterName ?? null,
        roleType: pc.roleType ?? null,
        callTime: "",
      })),
    });

    return NextResponse.json(
      { imported: newCast.length, skipped: projectCast.length - newCast.length },
      { status: 201 }
    );
  } catch (error) {
    logError({ route: "POST /api/production/talent-callsheets/[id]/import-cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
