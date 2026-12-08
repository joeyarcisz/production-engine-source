import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { projectLocationSearchResult, type ProjectLocationSearchResponse } from "@/lib/project-location-search";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  const project = await prisma.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  let semanticIds: string[] = [];
  if (query && jevSearchEnabled()) {
    const candidates = await prisma.location.findMany({
      where: { isEnabled: true },
      select: { id: true, name: true, description: true, city: true, region: true },
      orderBy: { name: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    semanticIds = await semanticSearchIds(query, candidates.map(row => ({ id: row.id, title: row.name, description: [row.description, row.city, row.region].filter(Boolean).join(" ") })));
  }
  const rows = await prisma.location.findMany({
    where: {
      isEnabled: true,
      ...(query ? { OR: [
        { id: { in: semanticIds } },
        { name: { contains: query, mode: "insensitive" } },
        { city: { contains: query, mode: "insensitive" } },
        { region: { contains: query, mode: "insensitive" } },
      ] } : {}),
    },
    select: { id: true, name: true, city: true, state: true, region: true, description: true, amenities: true, status: true },
    orderBy: { name: "asc" },
    take: 50,
  });
  const links = rows.length ? await prisma.projectLocation.findMany({
    where: { projectId: id, locationId: { in: rows.map((row) => row.id) } },
    select: { locationId: true },
  }) : [];
  const linkedIds = new Set(links.map((link) => link.locationId));
  const response: ProjectLocationSearchResponse = {
    results: rows.map((row) => projectLocationSearchResult(row, linkedIds.has(row.id))),
  };
  return NextResponse.json(response);
}

export const GET = withTenantRoute(GET_inner);
