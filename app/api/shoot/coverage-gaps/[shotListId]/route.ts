import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  computeCoverageGaps,
  summarizeCoverageGaps,
  type PlannedShot,
} from "@/lib/coverage-gap";

async function GET_inner(
  _: Request,
  { params }: { params: Promise<{ shotListId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { shotListId } = await params;
  try {
    const shotList = await prisma.shotList.findFirst({
      where: { id: shotListId },
      include: {
        project: { select: { status: true, deletedAt: true } },
        shots: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    });

    if (!shotList) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Archive filter doctrine: treat archived-project shot lists as not found
    // so stale data never leaks into cross-project views.
    if (shotList.project.deletedAt !== null) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const plannedShots: PlannedShot[] = shotList.shots.map((s) => ({
      id: s.id,
      description: s.description,
      // v1: Shot has no priority column; lib defaults unspecified to "editorial".
      priority: null,
    }));

    const capturedShotIds = new Set(
      shotList.shots.filter((s) => s.completed).map((s) => s.id),
    );

    const gaps = computeCoverageGaps({ plannedShots, capturedShotIds });
    const summary = summarizeCoverageGaps(gaps);

    return NextResponse.json({ shotListId, gaps, summary });
  } catch (error) {
    logError({ route: "GET /api/shoot/coverage-gaps/[shotListId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
