import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, refId } = await params;
    const body = await request.json();

    const existing = await prisma.referenceItem.findFirst({
      where: { id: refId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.category !== undefined) data.category = body.category;
    if (body.description !== undefined) data.description = body.description?.trim() || null;
    if (body.sourceAttribution !== undefined) data.sourceAttribution = body.sourceAttribution?.trim() || null;
    if (body.fileUrl !== undefined) data.fileUrl = body.fileUrl || null;
    if (body.externalUrl !== undefined) data.externalUrl = body.externalUrl?.trim() || null;
    if (body.fileType !== undefined) data.fileType = body.fileType || null;
    if (body.sortOrder !== undefined) data.sortOrder = body.sortOrder;

    const reference = await prisma.referenceItem.update({
      where: { id: refId },
      data,
    });

    return NextResponse.json(reference);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/references/[refId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; refId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, refId } = await params;

    const existing = await prisma.referenceItem.findFirst({
      where: { id: refId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.referenceItem.delete({ where: { id: refId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/references/[refId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
