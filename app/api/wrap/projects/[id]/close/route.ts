import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { emitProjectUpdated } from "@/lib/api-v1/webhook-payloads";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

/**
 * The Phase 8 marquee endpoint. Transitions a project to phase=closed only
 * after the user confirms the destructive/archive action in the UI. Billing
 * readiness and wrap-packet state remain advisory context; they do not lock
 * a producer out of finishing the project.
 */
async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const project = await prisma.project.findFirst({
      where: { id },
      select: { id: true, name: true, phase: true, status: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (project.phase === "closed") {
      return NextResponse.json(
        { error: "Project is already closed" },
        { status: 409 },
      );
    }

    const latestSnapshot = await prisma.billingReadinessSnapshot.findFirst({
      where: { projectId: id },
      orderBy: { runAt: "desc" },
      select: {
        id: true,
        ready: true,
        checksJson: true,
        runAt: true,
      },
    });

    const now = new Date();

    const wrapPacketCount = await prisma.wrapPacket.count({
      where: { projectId: id },
    });

    const closedAt = now;
    // Closing a project is the wrap-flow's terminal state. We set lifecycle
    // (phase + status) to closed AND deletedAt so closed projects fall out
    // of every default-active list. The legacy `status: "archived"` write
    // is gone: status now strictly tracks lifecycle, deletedAt tracks
    // visibility.
    // project_updated rides in the same transaction: the status and phase
    // an integration sees move to closed.
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.project.update({
        where: { id },
        data: { phase: "closed", status: "closed", closedAt, deletedAt: now },
        select: { id: true, phase: true, status: true, deletedAt: true },
      });
      await emitProjectUpdated(tx, id);
      return row;
    });

    try {
      await logActivity({
        type: "updated",
        description: "Project closed",
        projectId: id,
        metadata: {
          action: "close_project",
          closedByUserId: session.id,
          snapshotId: latestSnapshot?.id ?? null,
          billingReady: latestSnapshot?.ready ?? null,
          wrapPacketCount,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/projects/[id]/close (activity)" },
        actErr,
      );
    }

    return NextResponse.json({
      ok: true,
      project: updated,
      closedAt: closedAt.toISOString(),
    });
  } catch (error) {
    logError({ route: "POST /api/wrap/projects/[id]/close" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
