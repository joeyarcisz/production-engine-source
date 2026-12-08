import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const references = await prisma.referenceItem.findMany({
      where: { projectId: id },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(references);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/references" }, error);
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
    const { id } = await params;

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const body = await request.json();

    if (!body.title?.trim() || !body.category) {
      return NextResponse.json(
        { error: "title and category are required" },
        { status: 400 }
      );
    }

    const reference = await prisma.referenceItem.create({
      data: {
        // PE seam: explicit tenant stamp for the typed create (module 3).
        tenantId: project.tenantId,
        projectId: id,
        title: body.title.trim(),
        category: body.category,
        description: body.description?.trim() || null,
        sourceAttribution: body.sourceAttribution?.trim() || null,
        fileUrl: body.fileUrl || null,
        externalUrl: body.externalUrl?.trim() || null,
        fileType: body.fileType || null,
        sortOrder: body.sortOrder ?? 0,
      },
    });

    return NextResponse.json(reference, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/references" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
