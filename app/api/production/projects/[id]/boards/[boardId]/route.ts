import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, boardId } = await params;

    const board = await prisma.board.findFirst({
      where: { id: boardId, projectId },
      include: {
        elements: {
          orderBy: { sortOrder: "asc" },
          include: {
            columnChildren: { orderBy: { sortOrder: "asc" } },
          },
        },
        children: {
          include: {
            _count: {
              select: { elements: true, children: true },
            },
          },
        },
        _count: {
          select: { elements: true, children: true },
        },
      },
    });

    if (!board) {
      return NextResponse.json({ error: "Board not found" }, { status: 404 });
    }

    return NextResponse.json(board);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/boards/[boardId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, boardId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "change a board");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    const board = await prisma.board.update({
      where: { id: boardId, projectId },
      data: {
        ...(body.title !== undefined && { title: body.title.trim() }),
        ...(body.color !== undefined && { color: body.color }),
      },
      include: {
        _count: {
          select: { elements: true, children: true },
        },
      },
    });

    return NextResponse.json(board);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/boards/[boardId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, boardId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "delete a board");
    if (closedRefusal) return closedRefusal;

    const board = await prisma.board.findFirst({
      where: { id: boardId, projectId },
    });

    if (!board) {
      return NextResponse.json({ error: "Board not found" }, { status: 404 });
    }

    if (!board.parentId) {
      return NextResponse.json({ error: "Cannot delete root board" }, { status: 400 });
    }

    await prisma.board.delete({ where: { id: boardId } });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/boards/[boardId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
