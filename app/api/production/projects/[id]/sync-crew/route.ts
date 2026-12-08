import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { importProjectCrewToCallSheet } from "@/lib/project-crew-cascade";
import { reconcileProjectCrewRosters } from "@/lib/shoot-day";

/**
 * Project-level "Sync Roster" action. Pushes the project crew roster
 * (names and roles only) onto every call sheet on the project, then
 * reconciles each linked ScheduleDay so the same crew appears on the
 * schedule. Additive only: it never removes crew from a sheet or a day,
 * and rates never leave the roster (CrewCall has no rate column).
 *
 * This is the one-click equivalent of opening each call sheet and clicking
 * "Import Project Crew". It reuses importProjectCrewToCallSheet so the two
 * paths can never diverge.
 */
async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const project = await prisma.project.findFirst({
      where: { id },
      select: { id: true },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const callSheets = await prisma.callSheet.findMany({
      where: { projectId: id },
      select: { id: true, projectId: true, scheduleDayId: true },
    });

    let crewCallsImported = 0;
    for (const callSheet of callSheets) {
      const { imported } = await importProjectCrewToCallSheet(callSheet);
      crewCallsImported += imported;
    }

    const reconcile = await reconcileProjectCrewRosters(id);

    return NextResponse.json({
      callSheets: callSheets.length,
      crewCallsImported,
      crewCallsReconciled: reconcile.totalCrewCallsCreated,
      scheduleAssignmentsCreated: reconcile.totalScheduleAssignmentsCreated,
    });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/sync-crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
