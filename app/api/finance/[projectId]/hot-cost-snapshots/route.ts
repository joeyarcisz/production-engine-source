import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { computeEFC } from "@/lib/efc";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const CreateSchema = z.object({ notes: z.string().optional() });

function wire<T extends {
  estimateTotalCents: number;
  committedTotalCents: number;
  actualTotalCents: number;
  forecastTotalCents: number;
  varianceTotalCents: number;
}>(snapshot: T) {
  return {
    ...snapshot,
    estimateTotal: snapshot.estimateTotalCents / 100,
    committedTotal: snapshot.committedTotalCents / 100,
    actualTotal: snapshot.actualTotalCents / 100,
    forecastTotal: snapshot.forecastTotalCents / 100,
    varianceTotal: snapshot.varianceTotalCents / 100,
  };
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;
  const closedError = await refuseIfProjectClosed(
    projectId,
    "capture a hot cost snapshot",
  );
  if (closedError) return closedError;
  try {
    const body = CreateSchema.parse(await request.json().catch(() => ({})));
    const efc = await computeEFC(projectId);
    const snapshot = await prisma.hotCostSnapshot.create({
      data: {
        tenantId: auth.tenantId,
        projectId,
        capturedByUserId: auth.id,
        estimateTotalCents: Math.round(efc.estimate * 100),
        committedTotalCents: Math.round(efc.committed * 100),
        actualTotalCents: Math.round(efc.actual * 100),
        forecastTotalCents: Math.round(efc.forecast * 100),
        varianceTotalCents: Math.round(efc.variance * 100),
        byDepartment: efc.varianceByDepartment as unknown as Prisma.InputJsonValue,
        notes: body.notes ?? null,
      },
    });
    await logActivity({
      type: "created",
      description: `Captured hot cost snapshot (variance $${efc.variance.toLocaleString()})`,
      projectId,
      metadata: { action: "hot_cost_snapshot", snapshotId: snapshot.id },
    }).catch((error) =>
      logError(
        {
          route:
            "POST /api/finance/[projectId]/hot-cost-snapshots (activity)",
        },
        error,
      ),
    );
    return NextResponse.json(wire(snapshot), { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError(
      { route: "POST /api/finance/[projectId]/hot-cost-snapshots" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;
  try {
    const snapshots = await prisma.hotCostSnapshot.findMany({
      where: { projectId },
      orderBy: { capturedAt: "desc" },
      take: 100,
    });
    const userIds = snapshots
      .map((snapshot) => snapshot.capturedByUserId)
      .filter((id): id is string => Boolean(id));
    const users = userIds.length
      ? await prisma.authUser.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return NextResponse.json(
      snapshots.map((snapshot) =>
        wire({
          ...snapshot,
          capturedByUser: snapshot.capturedByUserId
            ? byId.get(snapshot.capturedByUserId) ?? null
            : null,
        }),
      ),
    );
  } catch (error) {
    logError(
      { route: "GET /api/finance/[projectId]/hot-cost-snapshots" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
