import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { CLIENT_STAGES } from "@/lib/portal-types";
import { requireTenant } from "@/lib/tenant-context";

const VALID_STAGES = CLIENT_STAGES.map((s) => s.key);

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const config = await prisma.clientPortalConfig.findFirst({
      where: { projectId },
    });

    if (!config) {
      return NextResponse.json({ error: "Portal config not found" }, { status: 404 });
    }

    return NextResponse.json(config);
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/config" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;
    const body = await request.json();

    const project = await prisma.project.findFirst({ where: { id: projectId }, select: { id: true } });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.stage !== undefined) {
      if (!VALID_STAGES.includes(body.stage)) {
        return NextResponse.json({ error: `Invalid stage. Must be one of: ${VALID_STAGES.join(", ")}` }, { status: 400 });
      }
      data.stage = body.stage;
    }
    if (body.description !== undefined) data.description = body.description?.trim() || null;
    if (body.milestones !== undefined) {
      if (!Array.isArray(body.milestones)) {
        return NextResponse.json({ error: "Milestones must be an array" }, { status: 400 });
      }
      data.milestones = body.milestones;
    }

    const config = await prisma.clientPortalConfig.upsert({
      where: {
        tenantId_projectId: {
          tenantId: requireTenant().tenantId,
          projectId,
        },
      },
      create: { tenantId: requireTenant().tenantId, projectId, ...data },
      update: data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated client portal config",
        metadata: { action: "portal_config" },
        projectId,
      });
    } catch (logErr) {
      logError({ route: "PATCH /api/admin/portal/[projectId]/config logActivity" }, logErr);
    }

    return NextResponse.json(config);
  } catch (error) {
    logError({ route: "PATCH /api/admin/portal/[projectId]/config" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
