import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string; itemId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId, itemId } = await params;
    const body = await request.json();

    const existing = await prisma.taskChecklistItem.findFirst({
      where: { id: itemId },
      include: { task: { select: { board: { select: { projectId: true } } } } },
    });
    if (!existing || existing.taskId !== taskId || existing.task.board.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "edit checklist items");
    if (closed) return closed;

    const data: Record<string, unknown> = {};
    if (body.text !== undefined) data.text = body.text.trim();
    if (body.completed !== undefined) data.completed = body.completed;
    if (body.position !== undefined) data.position = body.position;

    const item = await prisma.taskChecklistItem.update({
      where: { id: itemId },
      data,
    });

    return NextResponse.json(item);
  } catch (error) {
    logError({ route: "PATCH /api/production/tasks/boards/[projectId]/tasks/[taskId]/checklist/[itemId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string; itemId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId, itemId } = await params;

    const existing = await prisma.taskChecklistItem.findFirst({
      where: { id: itemId },
      include: { task: { select: { board: { select: { projectId: true } } } } },
    });
    if (!existing || existing.taskId !== taskId || existing.task.board.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "delete checklist items");
    if (closed) return closed;

    await prisma.taskChecklistItem.delete({ where: { id: itemId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/tasks/boards/[projectId]/tasks/[taskId]/checklist/[itemId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
