import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; boardId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, boardId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "change the board");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    if (!Array.isArray(body.updates)) {
      return NextResponse.json({ error: "updates must be an array" }, { status: 400 });
    }

    // Tenant ownership guard: confirm the parent board belongs to the caller's
    // tenant. Board is a project-child, so findFirst is auto-scoped via
    // project.tenantId; a cross-tenant boardId returns null and 404s.
    const board = await prisma.board.findFirst({
      where: { id: boardId },
      select: { id: true },
    });
    if (!board) {
      return NextResponse.json({ error: "Board not found" }, { status: 404 });
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    // parentColumnId re-parents an element onto another BoardElement; the
    // updateMany below scopes WHICH row is written, not what it points AT, so
    // without this a caller could re-parent onto another tenant's element.
    // One scoped read per DISTINCT id, in parallel.
    const parentColumnIds = [
      ...new Set(
        (body.updates as Array<{ parentColumnId?: unknown }>)
          .map((update) => update.parentColumnId)
          .filter((value): value is string => typeof value === "string" && value !== ""),
      ),
    ];
    const deniedRelation = await assertRelationTenants(
      parentColumnIds.map((parentColumnId) => [prisma.boardElement, parentColumnId] as const),
    );
    if (deniedRelation) return deniedRelation;

    // Scope every element write to this verified board via updateMany
    // (a filter op, so the extension also injects the grandchild tenant
    // filter). A forged element id from another board/tenant matches zero
    // rows instead of being repositioned.
    const results = await prisma.$transaction(
      body.updates.map(
        (update: {
          id: string;
          x?: number;
          y?: number;
          width?: number;
          height?: number;
          zIndex?: number;
          parentColumnId?: string | null;
          sortOrder?: number;
        }) =>
          prisma.boardElement.updateMany({
            where: { id: update.id, boardId },
            data: {
              ...(update.x !== undefined && { x: update.x }),
              ...(update.y !== undefined && { y: update.y }),
              ...(update.width !== undefined && { width: update.width }),
              ...(update.height !== undefined && { height: update.height }),
              ...(update.zIndex !== undefined && { zIndex: update.zIndex }),
              ...(update.parentColumnId !== undefined && { parentColumnId: update.parentColumnId }),
              ...(update.sortOrder !== undefined && { sortOrder: update.sortOrder }),
            },
          })
      )
    );

    const updated = results.reduce(
      (sum: number, r: { count: number }) => sum + r.count,
      0,
    );
    return NextResponse.json({ updated });
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/boards/[boardId]/elements/batch" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
