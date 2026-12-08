import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { emitProjectUpdated } from "@/lib/api-v1/webhook-payloads";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { assertProjectMayGoLive } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";

/**
 * The exact inverse of POST /api/wrap/projects/[id]/close.
 *
 * The generic project restore path only clears `deletedAt`. That is enough for
 * a project deleted from a list, but not for one that finished wrap: close
 * writes `phase`, `status`, `closedAt` and `deletedAt` together, so clearing
 * `deletedAt` alone leaves the project stuck at `phase: closed`, where the
 * close endpoint 409s and the archive gate blocks. The producer could reopen
 * once and never finish again.
 *
 * Reopening therefore reverses all four fields and lands the project back in
 * wrap, which is where a late vendor invoice or an unfinished closeout is dealt
 * with. `adminOnly` matches close: the two are one decision and should not have
 * different bars.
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
    // findFirst (not findUnique) so the tenant extension scopes the query.
    const project = await prisma.project.findFirst({
      where: { id },
      select: { id: true, name: true, phase: true, status: true, deletedAt: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (project.deletedAt === null && project.phase !== "closed") {
      return NextResponse.json(
        { error: "Project is not closed" },
        { status: 409 },
      );
    }

    // project_updated rides in the same transaction, the inverse of close.
    const updated = await prisma.$transaction(async (tx) => {
      // A closed or deleted job holds no slot; reopening it spends one, so it
      // meets the same plan limit as creating a job.
      await assertProjectMayGoLive(
        requireTenant().tenantId,
        project,
        { status: "wrap", restore: true },
        tx,
      );
      const row = await tx.project.update({
        where: { id },
        data: {
          phase: "wrap",
          status: "wrap",
          closedAt: null,
          deletedAt: null,
        },
        select: { id: true, phase: true, status: true, deletedAt: true },
      });
      await emitProjectUpdated(tx, id);
      return row;
    });

    try {
      await logActivity({
        type: "updated",
        description: "Project reopened from wrap",
        projectId: id,
        metadata: {
          action: "reopen_project",
          reopenedByUserId: session.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/projects/[id]/reopen (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true, project: updated });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/wrap/projects/[id]/reopen" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
