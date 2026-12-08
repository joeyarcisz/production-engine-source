import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;
    const body = await request.json();

    if (!Array.isArray(body.columns) || body.columns.length === 0) {
      return NextResponse.json({ error: "columns array is required" }, { status: 400 });
    }

    const board = await prisma.taskBoard.findFirst({
      where: { projectId },
      include: { tasks: { select: { id: true, status: true } } },
    });

    if (!board) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "edit task columns");
    if (closed) return closed;

    const renames: Record<string, string> = body.renames || {};
    if (Object.keys(renames).length > 0) {
      for (const [oldName, newName] of Object.entries(renames)) {
        await prisma.task.updateMany({
          where: { boardId: board.id, status: oldName },
          data: { status: newName },
        });
      }
    }

    const updatedTasks = await prisma.task.findMany({
      where: { boardId: board.id },
      select: { status: true },
    });

    const newColumns = body.columns as string[];
    const orphanedStatuses = updatedTasks
      .map((t) => t.status)
      .filter((s) => !newColumns.includes(s));

    if (orphanedStatuses.length > 0) {
      const unique = [...new Set(orphanedStatuses)];
      return NextResponse.json(
        { error: `Tasks exist in columns not in new list: ${unique.join(", ")}` },
        { status: 400 }
      );
    }

    const updated = await prisma.taskBoard.update({
      where: { projectId },
      data: { columns: newColumns },
    });

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/tasks/boards/[projectId]/columns" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
