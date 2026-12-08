import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getInternalBoardId } from "@/lib/internal-board";

async function load(taskId: string, itemId: string) {
  const boardId = await getInternalBoardId();
  return prisma.taskChecklistItem.findFirst({
    where: { id: itemId, taskId, task: { boardId } },
  });
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ taskId: string; itemId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId, itemId } = await params;
  const existing = await load(taskId, itemId);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await request.json();
  const data: Record<string, unknown> = {};
  if (body.text !== undefined) data.text = body.text.trim();
  if (body.completed !== undefined) data.completed = body.completed;
  if (body.position !== undefined) data.position = body.position;
  return NextResponse.json(
    await prisma.taskChecklistItem.update({ where: { id: itemId }, data }),
  );
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ taskId: string; itemId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { taskId, itemId } = await params;
  const existing = await load(taskId, itemId);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await prisma.taskChecklistItem.delete({ where: { id: itemId } });
  return NextResponse.json({ success: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
