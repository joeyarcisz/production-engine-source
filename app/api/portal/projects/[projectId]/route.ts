import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { hasProjectAccess } from "@/lib/client-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { getTenantTimeZone } from "@/lib/tenant-timezone";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const { projectId } = await params;

    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: {
        id: true,
        name: true,
        clientName: true,
        portalConfig: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Count visible documents, tasks, assets, and notifications
    const [documentsCount, tasksForClientCount, unreadNotifications, assetsCount, screeningCount] = await Promise.all([
      prisma.document.count({
        where: { projectId, status: { in: ["COMPLETED", "SENT"] } },
      }),
      prisma.portalTask.count({
        where: { projectId, assignedTo: "client", status: { not: "done" } },
      }),
      prisma.portalNotification.count({
        where: { projectId, forAdmin: false, read: false },
      }),
      prisma.portalAsset.count({
        where: { projectId },
      }),
      prisma.deliverable.count({
        where: { projectId, clientVisible: true },
      }),
    ]);

    return NextResponse.json({
      ...project,
      title: project.name,
      portalConfig: project.portalConfig || {
        stage: "discovery",
        description: null,
        milestones: [],
        heroImage: null,
      },
      documentsCount,
      assetsCount,
      tasksForClientCount,
      unreadNotifications,
      screeningCount,
      // The production's wall-clock zone. The portal is read by an external
      // client whose browser may sit anywhere; due dates belong to the
      // production's calendar, not the reader's.
      timeZone: await getTenantTimeZone(),
    });
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]" }, error);
    return NextResponse.json({ error: "Something went wrong on our end. Please try again." }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
