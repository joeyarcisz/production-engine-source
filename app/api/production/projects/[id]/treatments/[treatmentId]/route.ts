import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const treatment = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
      include: { files: true },
    });

    if (!treatment) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(treatment);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/treatments/[treatmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;
    const body = await request.json();

    const existing = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title.trim();
    if (body.status !== undefined) data.status = body.status;
    if (body.content !== undefined) data.content = body.content?.trim() || null;
    if (body.revisionNotes !== undefined) data.revisionNotes = body.revisionNotes?.trim() || null;

    // If status changes to SUBMITTED or APPROVED, supersede previous versions
    if (
      body.status &&
      (body.status === "SUBMITTED" || body.status === "APPROVED") &&
      body.status !== existing.status
    ) {
      await prisma.treatment.updateMany({
        where: {
          projectId: id,
          id: { not: treatmentId },
          status: { notIn: ["SUPERSEDED"] },
        },
        data: { status: "SUPERSEDED" },
      });
    }

    const treatment = await prisma.treatment.update({
      where: { id: treatmentId },
      data,
      include: { files: true },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated treatment",
        metadata: { action: "edit" },
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "PATCH /api/production/projects/[id]/treatments/[treatmentId] logActivity" }, logErr);
    }

    return NextResponse.json(treatment);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/treatments/[treatmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const existing = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.treatment.delete({ where: { id: treatmentId } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted treatment",
        metadata: { action: "delete" },
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "DELETE /api/production/projects/[id]/treatments/[treatmentId] logActivity" }, logErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/treatments/[treatmentId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
