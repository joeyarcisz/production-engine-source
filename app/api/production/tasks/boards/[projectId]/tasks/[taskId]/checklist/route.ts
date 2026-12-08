import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; taskId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, taskId } = await params;
    const body = await request.json();

    if (!body.text || typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 });
    }

    const task = await prisma.task.findFirst({
      where: { id: taskId },
      include: { board: { select: { projectId: true } } },
    });
    if (!task || task.board.projectId !== projectId) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "add checklist items");
    if (closed) return closed;

    const maxPosition = await prisma.taskChecklistItem.aggregate({
      where: { taskId },
      _max: { position: true },
    });

    const item = await prisma.taskChecklistItem.create({
      data: {
        tenantId: requireTenant().tenantId,
        taskId,
        text: body.text.trim(),
        position: (maxPosition._max.position ?? -1) + 1,
      },
    });

    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/tasks/boards/[projectId]/tasks/[taskId]/checklist" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
