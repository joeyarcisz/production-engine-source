import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { computeScriptMetadata } from "@/lib/script-metadata";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const scripts = await prisma.script.findMany({
      where: { projectId: id },
      include: { files: true },
      orderBy: { version: "desc" },
    });
    return NextResponse.json(scripts);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/scripts" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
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
    if (!body.title?.trim() || !body.createdBy?.trim()) {
      return NextResponse.json(
        { error: "title and createdBy are required" },
        { status: 400 },
      );
    }

    const newStatus = body.status ?? "INTERNAL_DRAFT";
    const content = typeof body.content === "string" ? body.content : null;
    const meta = computeScriptMetadata(content);

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.brief, body.briefId ?? null);
    if (deniedRelation) return deniedRelation;

    const script = await prisma.$transaction(async (tx) => {
      const maxResult = await tx.script.aggregate({
        where: { projectId: id },
        _max: { version: true },
      });
      const nextVersion = (maxResult._max.version ?? 0) + 1;

      // Locking a version retires every other live version. Treating
      // PRODUCTION_SCRIPT the same so producers can't have two production
      // scripts open at once.
      if (newStatus === "LOCKED" || newStatus === "PRODUCTION_SCRIPT") {
        await tx.script.updateMany({
          where: {
            projectId: id,
            status: { notIn: ["FINAL_ARCHIVE"] },
          },
          data: { status: "FINAL_ARCHIVE" },
        });
      }

      return tx.script.create({
        data: {
          tenantId: project.tenantId,
          projectId: id,
          briefId: body.briefId ?? null,
          version: nextVersion,
          title: body.title.trim(),
          status: newStatus,
          content,
          revisionNotes: body.revisionNotes?.trim() || null,
          createdBy: body.createdBy.trim(),
          source: body.source ?? "manual",
          externalDocUrl: body.externalDocUrl?.trim() || null,
          pageCount: meta.pageCount,
          runtimeSeconds: meta.runtimeSeconds,
          speakingRoleCount: meta.speakingRoleCount,
          locationCount: meta.locationCount,
          voNeeded: meta.voNeeded,
        },
        include: { files: true },
      });
    });

    try {
      await logActivity({
        type: "created",
        description: `Created script v${script.version}${script.title ? `: ${script.title}` : ""}`,
        projectId: id,
      });
    } catch (logErr) {
      logError(
        { route: "POST /api/production/projects/[id]/scripts logActivity" },
        logErr,
      );
    }

    return NextResponse.json(script, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/scripts" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
