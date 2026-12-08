import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id: projectId } = await params;
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();

  if (!q) {
    return NextResponse.json([]);
  }

  try {
    let semanticIds: string[] = [];
    if (jevSearchEnabled()) {
      const candidates = await prisma.boardElement.findMany({
        where: { board: { projectId } },
        select: { id: true, title: true, type: true, board: { select: { title: true } } },
        orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
      });
      semanticIds = await semanticSearchIds(q, candidates.map(row => ({ id: row.id, title: row.title ?? row.board.title, description: `${row.type} ${row.board.title}` })));
    }
    const elements = await prisma.boardElement.findMany({
      where: {
        board: { projectId },
        OR: [
          { id: { in: semanticIds } },
          { title: { contains: q, mode: "insensitive" } },
          { content: { contains: q, mode: "insensitive" } },
        ],
      },
      include: {
        board: { select: { id: true, title: true, parentId: true } },
      },
      take: 20,
    });

    return NextResponse.json(elements);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/boards/search" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
