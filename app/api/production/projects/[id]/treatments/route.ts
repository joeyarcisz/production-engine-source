import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const treatments = await prisma.treatment.findMany({
      where: { projectId: id },
      include: { files: true, _count: { select: { slides: true } } },
      orderBy: { version: "desc" },
    });

    return NextResponse.json(treatments);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/treatments" }, error);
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

    const project = await prisma.project.findFirst({ where: { id } });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const body = await request.json();

    if (!body.title?.trim() || !body.createdBy?.trim()) {
      return NextResponse.json(
        { error: "title and createdBy are required" },
        { status: 400 }
      );
    }

    const treatment = await prisma.$transaction(async (tx) => {
      const maxResult = await tx.treatment.aggregate({
        where: { projectId: id },
        _max: { version: true },
      });
      const nextVersion = (maxResult._max.version ?? 0) + 1;

      const newStatus = body.status || "DRAFT";

      // If submitting or approving, supersede previous versions
      if (newStatus === "SUBMITTED" || newStatus === "APPROVED") {
        await tx.treatment.updateMany({
          where: {
            projectId: id,
            status: { notIn: ["SUPERSEDED"] },
          },
          data: { status: "SUPERSEDED" },
        });
      }

      return tx.treatment.create({
        data: {
          // tenantId from project (already tenant-scoped via findFirst above).
          // Extension re-stamps with session tenantId as defense-in-depth.
          tenantId: project.tenantId,
          projectId: id,
          version: nextVersion,
          title: body.title.trim(),
          status: newStatus,
          content: body.content?.trim() || null,
          revisionNotes: body.revisionNotes?.trim() || null,
          createdBy: body.createdBy.trim(),
        },
        include: { files: true },
      });
    });

    try {
      await logActivity({
        type: "created",
        description: `Created treatment${treatment.title ? `: ${treatment.title}` : ""}`,
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "POST /api/production/projects/[id]/treatments logActivity" }, logErr);
    }

    return NextResponse.json(treatment, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/treatments" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
