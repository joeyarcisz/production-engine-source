import { withPortalRoute } from "@/lib/portal-route";
import { requireTenant } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { projectId, taskId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const task = await prisma.portalTask.findFirst({ where: { id: taskId } });
    if (!task || task.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (task.assignedTo !== "client") {
      return NextResponse.json({ error: "Cannot update this task" }, { status: 403 });
    }

    const body = await request.json();
    const status = body.status;
    if (!["todo", "in_progress", "done"].includes(status)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }

    const updated = await prisma.portalTask.update({
      where: { id: taskId },
      data: {
        status,
        completedAt: status === "done" ? new Date() : null,
      },
    });

    if (status === "done") {
      const clientName = session.type === "user" ? session.user.name : "Guest";
      await prisma.portalNotification.create({
        data: {
        tenantId: requireTenant().tenantId,
          projectId,
          type: "task_completed",
          message: `${clientName} completed: "${task.title}"`,
          forAdmin: true,
        },
      });
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/portal/projects/[projectId]/tasks/[taskId]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const PATCH = withPortalRoute(PATCH_inner);
