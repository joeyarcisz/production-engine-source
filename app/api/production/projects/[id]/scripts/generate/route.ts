import { JevGateRefusal } from "@/lib/ai/jev-scope-review";
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser, assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { draftScriptFromBrief } from "@/lib/assistant-script";
import { computeScriptMetadata } from "@/lib/script-metadata";
import type { Prisma } from "@prisma/client";

export const maxDuration = 300;

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function POST_inner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    // Client-supplied RELATION FK. The findFirst below runs ONLY when the
    // caller omits briefId, so it cannot validate a supplied one.
    let briefId: string | null = await assertRelationTenantOrThrow(
      prisma.brief,
      body.briefId ?? null,
      "Brief",
    );

    if (!briefId) {
      const latest = await prisma.brief.findFirst({
        where: { projectId: id },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      briefId = latest?.id ?? null;
    }

    if (!briefId) {
      return NextResponse.json(
        { error: "No brief linked to this project" },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      /* PE seam: donor Project.title is Project.name (module 3). */ select: { id: true, tenantId: true, name: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const { runId, output } = await draftScriptFromBrief(briefId);
    const meta = computeScriptMetadata(output.content);

    const script = await prisma.$transaction(async (tx) => {
      const maxResult = await tx.script.aggregate({
        where: { projectId: id },
        _max: { version: true },
      });
      const nextVersion = (maxResult._max.version ?? 0) + 1;
      return tx.script.create({
        data: {
          tenantId: project.tenantId,
          projectId: id,
          briefId,
          version: nextVersion,
          title: output.title,
          status: "INTERNAL_DRAFT",
          content: output.content,
          createdBy: user.email ?? "assistant",
          source: "generated_from_brief",
          pageCount: meta.pageCount,
          runtimeSeconds: meta.runtimeSeconds,
          speakingRoleCount: meta.speakingRoleCount,
          locationCount: meta.locationCount,
          voNeeded: meta.voNeeded || output.inferred.voNeeded,
        },
        include: { files: true },
      });
    });

    try {
      await logActivity({
        type: "created",
        description: `AP generated script v${script.version} from brief`,
        projectId: id,
        metadata: { runId, briefId } as Prisma.InputJsonValue,
      });
    } catch (logErr) {
      logError({ route: "scripts/generate logActivity" }, logErr);
    }

    return NextResponse.json({ script, runId });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/scripts/generate" }, error);
    const creditResponse = creditExhaustionResponse(error, "operator");
    if (error instanceof JevGateRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (creditResponse) return creditResponse;
    // Generation failures can carry raw AI-provider or DB internals; the
    // detail is in Vercel Logs via logError above, the browser gets
    // authored copy only.
    return NextResponse.json(
      {
        error:
          "The script could not be generated. Check that the project has a brief and try again.",
      },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
