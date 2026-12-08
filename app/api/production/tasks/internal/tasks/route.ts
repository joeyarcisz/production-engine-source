import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { getInternalBoardId } from "@/lib/internal-board";
import { attachTaskAssignees, refuseIfInvalidTaskAssignee } from "@/lib/task-assignees";

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const boardId = await getInternalBoardId();
  const tasks = await prisma.task.findMany({
    where: { boardId },
    orderBy: [{ position: "asc" }],
    include: { checklist: { orderBy: { position: "asc" } } },
  });
  return NextResponse.json(await attachTaskAssignees(tasks));
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const body = await request.json();
  if (!body.title || typeof body.title !== "string" || !body.title.trim()) {
    return NextResponse.json({ error: "Title is required" }, { status: 400 });
  }
  const assigneeError = await refuseIfInvalidTaskAssignee(body.assigneeId);
  if (assigneeError) return assigneeError;
  const boardId = await getInternalBoardId();
  const status = body.status || "To Do";
  const maximum = await prisma.task.aggregate({
    where: { boardId, status },
    _max: { position: true },
  });
  const task = await prisma.task.create({
    data: {
      tenantId: requireTenant().tenantId,
      boardId,
      title: body.title.trim(),
      description: body.description?.trim() || null,
      status,
      position: (maximum._max.position ?? -1) + 1,
      priority: body.priority || "medium",
      department: body.department || null,
      category: body.category || null,
      assigneeId: body.assigneeId || null,
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
      notes: body.notes?.trim() || null,
      isCritical: body.isCritical === true,
    },
    include: { checklist: { orderBy: { position: "asc" } } },
  });
  const [result] = await attachTaskAssignees([task]);
  return NextResponse.json(result, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
