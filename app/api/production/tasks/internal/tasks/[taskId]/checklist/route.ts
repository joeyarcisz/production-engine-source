import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { getInternalBoardId } from "@/lib/internal-board";

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ taskId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId } = await params;
  const body = await request.json();
  if (!body.text || typeof body.text !== "string" || !body.text.trim()) {
    return NextResponse.json({ error: "Text is required" }, { status: 400 });
  }
  const boardId = await getInternalBoardId();
  const task = await prisma.task.findFirst({
    where: { id: taskId, boardId },
    select: { id: true },
  });
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  const maximum = await prisma.taskChecklistItem.aggregate({
    where: { taskId },
    _max: { position: true },
  });
  const item = await prisma.taskChecklistItem.create({
    data: {
      tenantId: requireTenant().tenantId,
      taskId,
      text: body.text.trim(),
      position: (maximum._max.position ?? -1) + 1,
    },
  });
  return NextResponse.json(item, { status: 201 });
}

export const POST = withTenantRoute(POSTInner);
