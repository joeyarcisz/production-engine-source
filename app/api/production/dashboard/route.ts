import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner() {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      activeProjects,
      projectsByStatus,
      upcomingShootDays,
      recentCallSheets,
      totalCrewResult,
      totalShots,
      completedShots,
    ] = await Promise.all([
      // Count of projects NOT archived
      prisma.project.count({
        where: { deletedAt: null },
      }),

      // Group count by status
      prisma.project.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),

      // Next 10 schedule days from today
      prisma.scheduleDay.findMany({
        where: { date: { gte: today } },
        orderBy: { date: "asc" },
        take: 10,
        include: {
          // PE seam: donor Project.title is Project.name here (module 3).
          project: { select: { id: true, name: true } },
        },
      }),

      // Last 5 call sheets
      prisma.callSheet.findMany({
        orderBy: { shootDate: "desc" },
        take: 5,
        include: {
          // PE seam: donor Project.title is Project.name here (module 3).
          project: { select: { id: true, name: true } },
        },
      }),

      // Count of unique crew across active projects
      prisma.projectCrew.findMany({
        where: { project: { deletedAt: null } },
        distinct: ["name"],
        select: { name: true },
      }),

      // Total shots in active projects
      prisma.shot.count({
        where: { shotList: { project: { deletedAt: null } } },
      }),

      // Completed shots in active projects
      prisma.shot.count({
        where: {
          completed: true,
          shotList: { project: { deletedAt: null } },
        },
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of projectsByStatus) {
      statusCounts[row.status] = row._count._all;
    }

    return NextResponse.json({
      activeProjects,
      projectsByStatus: statusCounts,
      // PE seam: donor payload keeps the project `title` key.
      upcomingShootDays: upcomingShootDays.map((d) => ({
        ...d,
        project: { id: d.project.id, title: d.project.name },
      })),
      recentCallSheets: recentCallSheets.map((cs) => ({
        ...cs,
        project: { id: cs.project.id, title: cs.project.name },
      })),
      totalCrew: totalCrewResult.length,
      totalShots,
      completedShots,
    });
  } catch (error) {
    logError({ route: "GET /api/production/dashboard" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
