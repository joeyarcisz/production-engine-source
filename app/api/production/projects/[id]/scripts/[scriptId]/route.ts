import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { computeScriptMetadata } from "@/lib/script-metadata";
import type { ScriptStatus } from "@prisma/client";

interface RouteContext {
  params: Promise<{ id: string; scriptId: string }>;
}

async function GET_inner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, scriptId } = await params;
    const script = await prisma.script.findFirst({
      where: { id: scriptId, projectId: id },
      include: { files: true },
    });
    if (!script) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(script);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/scripts/[scriptId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, scriptId } = await params;
    const existing = await prisma.script.findFirst({
      where: { id: scriptId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = await request.json();
    const updates: Record<string, unknown> = {};

    if (typeof body.title === "string" && body.title.trim()) {
      updates.title = body.title.trim();
    }
    if (typeof body.revisionNotes === "string") {
      updates.revisionNotes = body.revisionNotes.trim() || null;
    }
    if (typeof body.externalDocUrl === "string") {
      updates.externalDocUrl = body.externalDocUrl.trim() || null;
    }
    if (typeof body.content === "string") {
      updates.content = body.content;
      const meta = computeScriptMetadata(body.content);
      updates.pageCount = meta.pageCount;
      updates.runtimeSeconds = meta.runtimeSeconds;
      updates.speakingRoleCount = meta.speakingRoleCount;
      updates.locationCount = meta.locationCount;
      updates.voNeeded = meta.voNeeded;
    }

    let nextStatus: ScriptStatus | null = null;
    if (typeof body.status === "string") {
      nextStatus = body.status as ScriptStatus;
      updates.status = nextStatus;
    }

    const script = await prisma.$transaction(async (tx) => {
      if (nextStatus === "LOCKED" || nextStatus === "PRODUCTION_SCRIPT") {
        await tx.script.updateMany({
          where: {
            projectId: id,
            id: { not: scriptId },
            status: { notIn: ["FINAL_ARCHIVE"] },
          },
          data: { status: "FINAL_ARCHIVE" },
        });
      }
      return tx.script.update({
        where: { id: scriptId },
        data: updates,
        include: { files: true },
      });
    });

    if (nextStatus) {
      try {
        await logActivity({
          type: "updated",
          description: `Script v${script.version} status: ${nextStatus}`,
          projectId: id,
        });
      } catch (logErr) {
        logError(
          { route: "PATCH script status logActivity" },
          logErr,
        );
      }
    }

    return NextResponse.json(script);
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/scripts/[scriptId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, scriptId } = await params;
    const existing = await prisma.script.findFirst({
      where: { id: scriptId, projectId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.script.delete({ where: { id: scriptId } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted script v${existing.version}`,
        projectId: id,
      });
    } catch (logErr) {
      logError({ route: "DELETE script logActivity" }, logErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/scripts/[scriptId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
