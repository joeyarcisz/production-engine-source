import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { getInternalBoardId } from "@/lib/internal-board";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { attachTaskAssignees } from "@/lib/task-assignees";

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const boardId = await getInternalBoardId();
    const board = await prisma.taskBoard.findFirst({
      where: { id: boardId },
      include: {
        tasks: {
          orderBy: [{ status: "asc" }, { position: "asc" }],
          include: {
            checklist: { orderBy: { position: "asc" } },
          },
        },
      },
    });

    if (!board) {
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ...board,
      tasks: await attachTaskAssignees(board.tasks),
    });
  } catch (error) {
    logError({ route: "GET /api/production/tasks/internal" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
