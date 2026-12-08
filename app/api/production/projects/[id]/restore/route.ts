import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { assertProjectMayGoLive } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";

const UNDO_WINDOW_MS = 30_000;

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const url = new URL(request.url);
    const undoToken = url.searchParams.get("activityId");

    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    // PE seam: donor Project.title is Project.name here (module 3).
    const existing = await prisma.project.findFirst({
      where: { id },
      select: { id: true, name: true, status: true, deletedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (!existing.deletedAt) {
      return NextResponse.json({ error: "Project is not deleted" }, { status: 409 });
    }

    // A deleted live job holds no slot; restoring it spends one, so it meets
    // the same plan limit as creating a job. Restoring a closed job never does.
    await prisma.$transaction(async (tx) => {
      await assertProjectMayGoLive(requireTenant().tenantId, existing, { restore: true }, tx);
      await tx.project.update({
        where: { id },
        data: { deletedAt: null },
      });
    });

    if (undoToken) {
      // True-undo path: the caller is reversing a delete they just made and
      // has the activity id returned by that delete. Prune the matching
      // entry instead of layering a restore entry on top, so the audit feed
      // reflects "nothing happened." All filter clauses are defense in
      // depth: projectId binds the token to this project, type+metadata
      // confirm it really is a delete entry, and the window prevents a
      // stale token from rewriting older history.
      try {
        const since = new Date(Date.now() - UNDO_WINDOW_MS);
        const match = await prisma.activity.findFirst({
          where: {
            id: undoToken,
            projectId: id,
            type: "updated",
            metadata: { path: ["action"], equals: "delete" },
            createdAt: { gte: since },
          },
          select: { id: true },
        });
        if (match) {
          await prisma.activity.delete({ where: { id: match.id } });
        }
      } catch (activityError) {
        logError(
          { route: "POST /api/production/projects/[id]/restore (undo prune)" },
          activityError,
        );
      }
    } else {
      try {
        await logActivity({
          type: "updated",
          description: `Restored project: ${existing.name}`,
          projectId: id,
          metadata: { action: "restore" },
        });
      } catch (activityError) {
        logError(
          { route: "POST /api/production/projects/[id]/restore (activity)" },
          activityError,
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof PlanLimitError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/production/projects/[id]/restore" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
