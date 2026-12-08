import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { canTransitionDPR } from "@/lib/dpr-status";
import { computeMealPenalty } from "@/lib/meal-penalty";
import { materializeDprActualizations } from "@/lib/dpr-actualization";
import { runAfter } from "@/lib/run-after";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const sessionUser = await getSessionUserFromRequest();
  if (!sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: {
        id: true,
        projectId: true,
        status: true,
        startedAt: true,
        shootDate: true,
        callSheet: { select: { callTime: true } },
      },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (!canTransitionDPR(dpr.status, "wrapped")) {
      return NextResponse.json(
        { error: `Cannot wrap DPR from status "${dpr.status}"` },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(dpr.projectId, "wrap this daily production report");
    if (closedError) return closedError;

    // Determine callAt for meal penalty computation.
    // callSheet.callTime is a time string like "07:00"; combine with shootDate to get a Date.
    let callAt: Date | null = null;
    if (dpr.callSheet?.callTime) {
      const [hours, minutes] = dpr.callSheet.callTime.split(":").map(Number);
      const base = new Date(dpr.shootDate);
      base.setUTCHours(hours ?? 0, minutes ?? 0, 0, 0);
      callAt = base;
    } else {
      callAt = dpr.startedAt ?? null;
    }

    // Fetch meal events for this DPR ordered by calledAt asc
    const meals = await prisma.mealEvent.findMany({
      where: { dprId: id },
      orderBy: { calledAt: "asc" },
      select: { id: true, calledAt: true },
    });

    // Compute penalty rollup if we have a callAt anchor
    let totalPenaltyUnits = 0;
    let firstMealUnits = 0;
    let secondMealUnits = 0;

    if (callAt) {
      const result = computeMealPenalty({
        callAt,
        firstMealCalledAt: meals[0]?.calledAt ?? null,
        secondMealCalledAt: meals[1]?.calledAt ?? null,
      });
      firstMealUnits = result.firstMealUnits;
      secondMealUnits = result.secondMealUnits;
      totalPenaltyUnits = result.totalUnits;
    }

    const wrappedAt = new Date();

    // Execute wrap + penalty updates in a transaction
    const updated = await prisma.$transaction(async (tx) => {
      const wrappedDpr = await tx.dailyProductionReport.update({
        where: { id },
        data: {
          status: "wrapped",
          wrappedAt,
          wrappedByUserId: sessionUser.id,
        },
      });

      // Update penaltyUnits on each meal event
      if (callAt && meals[0]) {
        await tx.mealEvent.update({
          where: { id: meals[0].id },
          data: { penaltyUnits: firstMealUnits },
        });
      }
      if (callAt && meals[1]) {
        await tx.mealEvent.update({
          where: { id: meals[1].id },
          data: { penaltyUnits: secondMealUnits },
        });
      }

      return wrappedDpr;
    });

    try {
      await logActivity({
        type: "updated",
        description: "Wrapped DPR",
        projectId: dpr.projectId,
        metadata: { action: "wrap_dpr", dprId: id, totalPenaltyUnits },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/dprs/[id]/wrap (activity)" }, actErr);
    }

    // Materialize approved hot costs into ActualizationEntry rows so
    // finance has visibility on day-of without a separate manual step.
    // Runs out-of-band so the wrap response returns immediately.
    runAfter(() => materializeDprActualizations(id));

    return NextResponse.json({
      ...updated,
      mealPenaltyRollup: {
        callAt: callAt?.toISOString() ?? null,
        firstMealUnits,
        secondMealUnits,
        totalPenaltyUnits,
      },
    });
  } catch (error) {
    logError({ route: "POST /api/shoot/dprs/[id]/wrap" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
