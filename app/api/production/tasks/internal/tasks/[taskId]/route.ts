import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getInternalBoardId } from "@/lib/internal-board";
import { attachTaskAssignees, refuseIfInvalidTaskAssignee } from "@/lib/task-assignees";

async function load(taskId: string) {
  const boardId = await getInternalBoardId();
  return prisma.task.findFirst({
    where: { id: taskId, boardId },
    include: { checklist: { orderBy: { position: "asc" } } },
  });
}

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId } = await params;
  const task = await load(taskId);
  if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [result] = await attachTaskAssignees([task]);
  return NextResponse.json(result);
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId } = await params;
  const body = await request.json();
  const assigneeError = await refuseIfInvalidTaskAssignee(body.assigneeId);
  if (assigneeError) return assigneeError;
  const existing = await load(taskId);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const data: Record<string, unknown> = {};
  if (body.title !== undefined) data.title = body.title.trim();
  if (body.description !== undefined) data.description = body.description?.trim() || null;
  if (body.priority !== undefined) data.priority = body.priority;
  if (body.department !== undefined) data.department = body.department || null;
  if (body.category !== undefined) data.category = body.category || null;
  if (body.assigneeId !== undefined) data.assigneeId = body.assigneeId || null;
  if (body.dueDate !== undefined) data.dueDate = body.dueDate ? new Date(body.dueDate) : null;
  if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
  if (body.isCritical !== undefined) data.isCritical = body.isCritical === true;
  if (body.position !== undefined) data.position = body.position;
  if (body.status !== undefined && body.status !== existing.status) {
    data.status = body.status;
    if (body.position === undefined) {
      const maximum = await prisma.task.aggregate({
        where: { boardId: existing.boardId, status: body.status },
        _max: { position: true },
      });
      data.position = (maximum._max.position ?? -1) + 1;
    }
  }
  const task = await prisma.task.update({
    where: { id: taskId },
    data,
    include: { checklist: { orderBy: { position: "asc" } } },
  });
  const [result] = await attachTaskAssignees([task]);
  return NextResponse.json(result);
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId } = await params;
  const existing = await load(taskId);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await prisma.task.delete({ where: { id: taskId } });
  return NextResponse.json({ success: true });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
