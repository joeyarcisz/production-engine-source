import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId } = await params;

    const boards = await prisma.board.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      include: {
        _count: {
          select: { elements: true, children: true },
        },
      },
    });

    return NextResponse.json(boards);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/boards" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "add a board");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    // If creating a root board (no parentId), check if one already exists
    if (!body.parentId) {
      const existing = await prisma.board.findFirst({
        where: { projectId, parentId: null },
        include: {
          _count: {
            select: { elements: true, children: true },
          },
        },
      });
      if (existing) {
        return NextResponse.json(existing);
      }
    }

    // Client-supplied RELATION FK: Board.parentId is a self-relation onto a
    // tenant-scoped model. The findFirst above runs ONLY on the !body.parentId
    // branch, so it cannot validate this value; without an explicit check a
    // caller could parent a board under another tenant's board (which also
    // couples the two through onDelete: Cascade).
    const deniedParent = await assertRelationTenant(prisma.board, body.parentId || null);
    if (deniedParent) return deniedParent;

    const board = await prisma.board.create({
      data: {
        // PE seam: explicit tenant stamp for the typed create (module 3).
        tenantId: requireTenant().tenantId,
        projectId,
        parentId: body.parentId || null,
        title: body.title?.trim() || "Untitled Board",
        color: body.color || "#4488ff",
      },
      include: {
        _count: {
          select: { elements: true, children: true },
        },
      },
    });

    return NextResponse.json(board, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/boards" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
