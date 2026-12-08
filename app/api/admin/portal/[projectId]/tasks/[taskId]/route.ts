import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { deletePortalTask } from "@/lib/portal-task-delete";

const patchSchema = z.object({
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  priority: z.enum(["normal", "urgent"]).optional(),
  description: z.string().max(5000).nullable().optional(),
});

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { projectId, taskId } = await params;
  const task = await prisma.portalTask.findFirst({
    where: { id: taskId, projectId },
  });
  if (!task)
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid task update" }, { status: 400 });
  }
  const body = parsed.data;
  const updated = await prisma.portalTask.update({
    where: { id: taskId },
    data: {
      ...body,
      ...(body.status
        ? { completedAt: body.status === "done" ? new Date() : null }
        : {}),
    },
  });
  if (body.status === "done" && task.createdBy === "client") {
    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        forAdmin: false,
        type: "task_completed",
        message: `Production completed your request: "${task.title}"`,
      },
    });
  }
  return NextResponse.json(updated);
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { projectId, taskId } = await params;
    const deleted = await deletePortalTask(projectId, taskId);
    if (!deleted) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/admin/portal/[projectId]/tasks/[taskId]" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
