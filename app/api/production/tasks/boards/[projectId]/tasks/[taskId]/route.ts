import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { attachTaskAssignees, refuseIfInvalidTaskAssignee } from "@/lib/task-assignees";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId } = await params;

    const task = await prisma.task.findFirst({
      where: { id: taskId },
      include: {
        board: { select: { projectId: true } },
        // PE seam: donor assignee include resolves via attachTaskAssignees.
        checklist: { orderBy: { position: "asc" } },
      },
    });
    if (!task || task.board.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const [withAssignee] = await attachTaskAssignees([task]);
    return NextResponse.json(withAssignee);
  } catch (error) {
    logError({ route: "GET /api/production/tasks/boards/[projectId]/tasks/[taskId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId } = await params;
    const body = await request.json();

    const existing = await prisma.task.findFirst({
      where: { id: taskId },
      include: { board: { select: { projectId: true } } },
    });
    if (!existing || existing.board.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const assigneeError = await refuseIfInvalidTaskAssignee(body.assigneeId);
    if (assigneeError) return assigneeError;
    const closed = await refuseIfProjectClosed(projectId, "edit tasks");
    if (closed) return closed;

    const data: Record<string, unknown> = {};

    if (body.title !== undefined) data.title = body.title.trim();
    if (body.description !== undefined) data.description = body.description?.trim() || null;
    if (body.priority !== undefined) data.priority = body.priority;
    if (body.department !== undefined) data.department = body.department || null;
    if (body.category !== undefined) data.category = body.category || null;
    if (body.assigneeId !== undefined) data.assigneeId = body.assigneeId || null;
    if (body.dueDate !== undefined) data.dueDate = body.dueDate ? new Date(body.dueDate) : null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.position !== undefined) data.position = body.position;

    if (body.status !== undefined && body.status !== existing.status) {
      data.status = body.status;
      if (body.position === undefined) {
        const maxPosition = await prisma.task.aggregate({
          where: { boardId: existing.boardId, status: body.status },
          _max: { position: true },
        });
        data.position = (maxPosition._max.position ?? -1) + 1;
      }
    }

    const task = await prisma.task.update({
      where: { id: taskId },
      data,
      include: {
        // PE seam: donor assignee include resolves via attachTaskAssignees.
        checklist: { orderBy: { position: "asc" } },
      },
    });

    const [withAssignee] = await attachTaskAssignees([task]);
    return NextResponse.json(withAssignee);
  } catch (error) {
    logError({ route: "PATCH /api/production/tasks/boards/[projectId]/tasks/[taskId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId } = await params;

    const existing = await prisma.task.findFirst({
      where: { id: taskId },
      include: { board: { select: { projectId: true } } },
    });
    if (!existing || existing.board.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "delete tasks");
    if (closed) return closed;

    await prisma.task.delete({ where: { id: taskId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/tasks/boards/[projectId]/tasks/[taskId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
