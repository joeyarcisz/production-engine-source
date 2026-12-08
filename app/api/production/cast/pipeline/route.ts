import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Cross-project casting pipeline.
 *
 * Returns ProjectCast rows across all active (non-archived) projects,
 * with enough denormalized fields to render a kanban grouped by
 * BookingStatus. Stalled rows (CONTACTED or NEGOTIATING with no
 * updates in >14 days) are flagged for follow-up surfacing.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

const STALLED_DAYS = 14;
const STALLED_STATUSES = ["CONTACTED", "NEGOTIATING"] as const;

async function GET_inner() {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const rows = await prisma.projectCast.findMany({
      where: {
        project: { deletedAt: null },
      },
      orderBy: { updatedAt: "desc" },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true, phase: true } },
        castMember: {
          select: {
            id: true,
            name: true,
            photoUrl: true,
            instagramHandle: true,
            tiktokHandle: true,
            youtubeHandle: true,
            xHandle: true,
            influencerTier: true,
            unionStatus: true,
          },
        },
      },
    });

    const now = Date.now();
    const stalledCutoff = new Date(now - STALLED_DAYS * 86_400_000);

    const enriched = rows.map((r) => ({
      id: r.id,
      bookingStatus: r.bookingStatus,
      roleType: r.roleType,
      characterName: r.characterName,
      dayRate: r.dayRateCents != null ? r.dayRateCents / 100 : null,
      totalFee: r.totalFeeCents != null ? r.totalFeeCents / 100 : null,
      updatedAt: r.updatedAt.toISOString(),
      daysSinceUpdate: Math.floor(
        (now - r.updatedAt.getTime()) / 86_400_000,
      ),
      stalled:
        STALLED_STATUSES.includes(
          r.bookingStatus as typeof STALLED_STATUSES[number],
        ) && r.updatedAt < stalledCutoff,
      // PE seam: donor payload keeps the `title` key.
      project: { id: r.project.id, title: r.project.name, phase: r.project.phase },
      castMember: r.castMember,
    }));

    return NextResponse.json({
      rows: enriched,
      stalledDays: STALLED_DAYS,
    });
  } catch (error) {
    logError({ route: "GET /api/production/cast/pipeline" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
