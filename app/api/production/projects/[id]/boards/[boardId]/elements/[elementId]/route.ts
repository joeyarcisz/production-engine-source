import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; boardId: string; elementId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, elementId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "change the board");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    // Tenant ownership guard: update-by-id is NOT auto-scoped. findFirst is
    // (scoped via board.project.tenantId), so a cross-tenant elementId 404s
    // before any mutation. (The DELETE handler below already guards this way.)
    const owned = await prisma.boardElement.findFirst({
      where: { id: elementId },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Element not found" }, { status: 404 });
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.boardElement, body.parentColumnId],
      [prisma.boardElement, body.lineFromId],
      [prisma.boardElement, body.lineToId],
    ]);
    if (deniedRelation) return deniedRelation;

    const element = await prisma.boardElement.update({
      where: { id: elementId },
      data: {
        ...(body.x !== undefined && { x: body.x }),
        ...(body.y !== undefined && { y: body.y }),
        ...(body.width !== undefined && { width: body.width }),
        ...(body.height !== undefined && { height: body.height }),
        ...(body.zIndex !== undefined && { zIndex: body.zIndex }),
        ...(body.title !== undefined && { title: body.title }),
        ...(body.content !== undefined && { content: body.content }),
        ...(body.color !== undefined && { color: body.color }),
        ...(body.url !== undefined && { url: body.url }),
        ...(body.fileUrl !== undefined && { fileUrl: body.fileUrl }),
        ...(body.fileName !== undefined && { fileName: body.fileName }),
        ...(body.fileSize !== undefined && { fileSize: body.fileSize }),
        ...(body.fileType !== undefined && { fileType: body.fileType }),
        ...(body.parentColumnId !== undefined && { parentColumnId: body.parentColumnId }),
        ...(body.sortOrder !== undefined && { sortOrder: body.sortOrder }),
        ...(body.lineFromId !== undefined && { lineFromId: body.lineFromId }),
        ...(body.lineToId !== undefined && { lineToId: body.lineToId }),
        ...(body.lineStyle !== undefined && { lineStyle: body.lineStyle }),
      },
      include: {
        columnChildren: { orderBy: { sortOrder: "asc" } },
      },
    });

    return NextResponse.json(element);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/boards/[boardId]/elements/[elementId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; boardId: string; elementId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, elementId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "remove from the board");
    if (closedRefusal) return closedRefusal;

    const element = await prisma.boardElement.findFirst({
      where: { id: elementId },
    });

    if (!element) {
      return NextResponse.json({ error: "Element not found" }, { status: 404 });
    }

    if (element.type === "board" && element.linkedBoardId) {
      try {
        await prisma.board.delete({ where: { id: element.linkedBoardId } });
      } catch (error) {
        logError({ route: "DELETE /api/production/projects/[id]/boards/[boardId]/elements/[elementId] (linked board cleanup)" }, error);
        // Already deleted or not found: continue
      }
    }

    if (element.type === "column") {
      await prisma.boardElement.updateMany({
        where: { parentColumnId: elementId },
        data: { parentColumnId: null },
      });
    }

    await prisma.boardElement.delete({ where: { id: elementId } });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/boards/[boardId]/elements/[elementId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
