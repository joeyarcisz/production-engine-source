import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { canTransitionDPR } from "@/lib/dpr-status";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, projectId: true, status: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (!canTransitionDPR(dpr.status, "in_progress")) {
      return NextResponse.json(
        { error: `Cannot start DPR from status "${dpr.status}"` },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(dpr.projectId, "start this daily production report");
    if (closedError) return closedError;

    const updated = await prisma.dailyProductionReport.update({
      where: { id },
      data: { status: "in_progress", startedAt: new Date() },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Started DPR",
        projectId: dpr.projectId,
        metadata: { action: "start_dpr", dprId: id },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/dprs/[id]/start (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "POST /api/shoot/dprs/[id]/start" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
