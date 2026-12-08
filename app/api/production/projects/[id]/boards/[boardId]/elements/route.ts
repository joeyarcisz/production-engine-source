import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { boardId } = await params;

    const elements = await prisma.boardElement.findMany({
      where: { boardId },
      orderBy: { sortOrder: "asc" },
      include: {
        columnChildren: { orderBy: { sortOrder: "asc" } },
      },
    });

    return NextResponse.json(elements);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/boards/[boardId]/elements" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, boardId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "add to the board");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    if (!body.type) {
      return NextResponse.json({ error: "type is required" }, { status: 400 });
    }

    let linkedBoardId: string | null = null;

    if (body.type === "board") {
      const board = await prisma.board.findFirst({ where: { id: boardId } });
      if (board) {
        const newBoard = await prisma.board.create({
          data: {
            // PE seam: explicit tenant stamp for the typed create (module 3).
            tenantId: requireTenant().tenantId,
            projectId: board.projectId,
            parentId: boardId,
            title: body.title?.trim() || "Untitled Board",
            color: body.color || "#4488ff",
          },
        });
        linkedBoardId = newBoard.id;
      }
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    // parentColumn / lineFrom / lineTo all connect to BoardElement, and
    // `connect: { id }` is just as unvalidated as a bare FK column.
    const deniedRelation = await assertRelationTenants([
      [prisma.boardElement, body.parentColumnId ?? null],
      [prisma.boardElement, body.lineFromId ?? null],
      [prisma.boardElement, body.lineToId ?? null],
      // linkedBoardId is a bare column (no @relation in the schema), but a
      // foreign id would still cross-link two workspaces' boards.
      [prisma.board, typeof body.linkedBoardId === "string" ? body.linkedBoardId : null],
    ]);
    if (deniedRelation) return deniedRelation;

    // Build optional relation connections
    const parentColumnConnect = body.parentColumnId
      ? { parentColumn: { connect: { id: body.parentColumnId } } }
      : {};
    const linkedBoardConnect = (linkedBoardId ?? body.linkedBoardId)
      ? { linkedBoardId: linkedBoardId ?? body.linkedBoardId }
      : {};
    const lineFromConnect = body.lineFromId
      ? { lineFrom: { connect: { id: body.lineFromId } } }
      : {};
    const lineToConnect = body.lineToId
      ? { lineTo: { connect: { id: body.lineToId } } }
      : {};

    const element = await prisma.boardElement.create({
      data: {
        // PE seam: explicit tenant stamp for the typed create (module 3).
        tenantId: requireTenant().tenantId,
        board: { connect: { id: boardId } },
        type: body.type,
        x: body.x ?? null,
        y: body.y ?? null,
        width: body.width ?? null,
        height: body.height ?? null,
        zIndex: body.zIndex ?? 0,
        title: body.title ?? null,
        content: body.content ?? null,
        color: body.color ?? null,
        url: body.url ?? null,
        fileUrl: body.fileUrl ?? null,
        fileName: body.fileName ?? null,
        fileSize: body.fileSize ?? null,
        fileType: body.fileType ?? null,
        sortOrder: body.sortOrder ?? 0,
        lineStyle: body.lineStyle ?? null,
        ...parentColumnConnect,
        ...linkedBoardConnect,
        ...lineFromConnect,
        ...lineToConnect,
      },
      include: {
        columnChildren: { orderBy: { sortOrder: "asc" } },
      },
    });

    return NextResponse.json(element, { status: 201 });
  } catch (err) {
    logError({ route: "POST /api/production/boards/[id]/elements" }, err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
