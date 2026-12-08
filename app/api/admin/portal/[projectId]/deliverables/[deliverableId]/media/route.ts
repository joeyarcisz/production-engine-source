import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId, deliverableId } = await params;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId },
    });

    if (!deliverable || deliverable.projectId !== projectId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = await request.json();

    const isValidUrl = (v: unknown): boolean => {
      if (!v) return true;
      if (typeof v !== "string") return false;
      try { new URL(v); return true; } catch { return false; }
    };

    const data: Record<string, unknown> = {};
    if (body.blobUrl !== undefined) {
      if (!isValidUrl(body.blobUrl)) {
        return NextResponse.json({ error: "blobUrl must be a valid URL" }, { status: 400 });
      }
      data.blobUrl = body.blobUrl || null;
    }
    if (body.externalUrl !== undefined) {
      if (!isValidUrl(body.externalUrl)) {
        return NextResponse.json({ error: "externalUrl must be a valid URL" }, { status: 400 });
      }
      data.externalUrl = body.externalUrl || null;
    }
    if (body.thumbnailUrl !== undefined) {
      if (!isValidUrl(body.thumbnailUrl)) {
        return NextResponse.json({ error: "thumbnailUrl must be a valid URL" }, { status: 400 });
      }
      data.thumbnailUrl = body.thumbnailUrl || null;
    }
    if (body.clientVisible !== undefined) data.clientVisible = Boolean(body.clientVisible);

    const updated = await prisma.deliverable.update({
      where: { id: deliverableId },
      data,
    });

    if (body.clientVisible === true && !deliverable.clientVisible) {
      await prisma.portalNotification.create({
        data: {
        tenantId: requireTenant().tenantId,
          projectId,
          type: "new_review",
          message: `A new review cut is ready: "${deliverable.title}"`,
          forAdmin: false,
        },
      });
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/admin/portal/[projectId]/deliverables/[deliverableId]/media" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
