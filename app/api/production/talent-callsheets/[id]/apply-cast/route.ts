import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

async function POST_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const callSheet = await prisma.talentCallSheet.findFirst({
      where: { id },
      include: {
        talentCalls: { select: { castMemberId: true } },
      },
    });

    if (!callSheet) {
      return NextResponse.json({ error: "Talent call sheet not found" }, { status: 404 });
    }

    // Load all confirmed cast for the project
    const confirmedCast = await prisma.projectCast.findMany({
      where: {
        projectId: callSheet.projectId,
        bookingStatus: "CONFIRMED",
      },
      include: {
        castMember: { select: { id: true, name: true } },
      },
    });

    // Build a set of castMemberIds already on this call sheet
    const existingCastMemberIds = new Set(
      callSheet.talentCalls
        .map((tc) => tc.castMemberId)
        .filter((cid): cid is string => cid !== null)
    );

    // Find confirmed cast not yet on the call sheet
    const toAdd = confirmedCast.filter(
      (pc) => !existingCastMemberIds.has(pc.castMemberId)
    );

    if (toAdd.length === 0) {
      return NextResponse.json({ added: 0, skipped: confirmedCast.length, message: "All confirmed cast already on call sheet" });
    }

    await prisma.$transaction(
      toAdd.map((pc) =>
        prisma.talentCall.create({
          data: {
            tenantId: requireTenant().tenantId,
            talentCallSheetId: id,
            castMemberId: pc.castMemberId,
            name: pc.castMember.name,
            characterName: pc.characterName ?? null,
            roleType: pc.roleType ?? null,
            callTime: callSheet.generalCallTime,
          },
        })
      )
    );

    const alreadyPresent = confirmedCast.length - toAdd.length;
    return NextResponse.json({ added: toAdd.length, skipped: alreadyPresent });
  } catch (error) {
    logError({ route: "POST /api/production/talent-callsheets/[id]/apply-cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
