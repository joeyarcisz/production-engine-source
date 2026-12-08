import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { attachTaskAssignees, refuseIfInvalidTaskAssignee } from "@/lib/task-assignees";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const board = await prisma.taskBoard.findFirst({ where: { projectId } });
    if (!board) {
      return NextResponse.json({ error: "Board not found" }, { status: 404 });
    }

    const tasks = await prisma.task.findMany({
      where: { boardId: board.id },
      orderBy: [{ position: "asc" }],
      include: {
        // PE seam: donor assignee include resolves via attachTaskAssignees.
        checklist: { orderBy: { position: "asc" } },
      },
    });

    return NextResponse.json(await attachTaskAssignees(tasks));
  } catch (error) {
    logError({ route: "GET /api/production/tasks/boards/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;
    const body = await request.json();

    if (!body.title || typeof body.title !== "string" || !body.title.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const board = await prisma.taskBoard.findFirst({ where: { projectId } });
    if (!board) {
      return NextResponse.json({ error: "Board not found" }, { status: 404 });
    }

    const assigneeError = await refuseIfInvalidTaskAssignee(body.assigneeId);
    if (assigneeError) return assigneeError;
    const closed = await refuseIfProjectClosed(projectId, "create tasks");
    if (closed) return closed;

    const status = body.status || "To Do";

    const maxPosition = await prisma.task.aggregate({
      where: { boardId: board.id, status },
      _max: { position: true },
    });
    const position = (maxPosition._max.position ?? -1) + 1;

    const task = await prisma.task.create({
      data: {
        tenantId: requireTenant().tenantId,
        boardId: board.id,
        title: body.title.trim(),
        description: body.description?.trim() || null,
        status,
        position,
        priority: body.priority || "medium",
        department: body.department || null,
        category: body.category || null,
        assigneeId: body.assigneeId || null,
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        notes: body.notes?.trim() || null,
        isCritical: body.isCritical === true,
      },
      include: {
        // PE seam: donor assignee include resolves via attachTaskAssignees.
        checklist: { orderBy: { position: "asc" } },
      },
    });

    const [withAssignee] = await attachTaskAssignees([task]);
    return NextResponse.json(withAssignee, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/tasks/boards/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
