import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  ensureProjectTaskBoard,
  loadSerializedPlan,
} from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const ACTION_STATUSES = new Set([
  "proposed",
  "sent_to_dp_gaffer",
  "approved",
  "revised",
  "ignored",
]);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function createDpGafferTask(input: {
  tenantId: string;
  projectId: string;
  title: string;
  detail: string;
  targetRole: string | null;
}) {
  const board = await ensureProjectTaskBoard(input.tenantId, input.projectId);
  const status = "To Do";
  const maxPosition = await prisma.task.aggregate({
    where: { tenantId: input.tenantId, boardId: board.id, status },
    _max: { position: true },
  });
  return prisma.task.create({
    data: {
      tenantId: input.tenantId,
      boardId: board.id,
      title: `DP/gaffer review: ${input.title}`,
      description: [
        input.detail,
        input.targetRole ? `Target: ${input.targetRole}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
      status,
      position: (maxPosition._max.position ?? -1) + 1,
      priority: "medium",
      category: "Cinematography",
      notes: "Created from Cinematography AI. Review is collaborative, not a gate.",
    },
  });
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string; actionId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId, actionId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const existing = await prisma.cinematographyPlanAction.findFirst({
      where: {
        id: actionId,
        tenantId: auth.tenantId,
        plan: { projectId },
      },
      include: { plan: { select: { id: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Action not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const status =
      typeof body.status === "string" && ACTION_STATUSES.has(body.status)
        ? body.status
        : null;
    if (!status) {
      return NextResponse.json({ error: "Valid status is required" }, { status: 400 });
    }

    const payload = asRecord(existing.payload);
    let taskId = typeof payload.taskId === "string" ? payload.taskId : null;
    if (status === "sent_to_dp_gaffer" && !taskId) {
      const task = await createDpGafferTask({
        tenantId: auth.tenantId,
        projectId,
        title: typeof payload.title === "string" ? payload.title : existing.actionType,
        detail: typeof payload.detail === "string" ? payload.detail : "",
        targetRole:
          typeof payload.targetRole === "string" ? payload.targetRole : null,
      });
      taskId = task.id;
    }

    const action = await prisma.cinematographyPlanAction.update({
      where: { id: actionId },
      data: {
        status,
        payload: { ...payload, taskId } as Prisma.InputJsonValue,
      },
    });
    const plan = await loadSerializedPlan(
      auth.tenantId,
      projectId,
      existing.plan.id,
    );
    return NextResponse.json({ action, plan });
  } catch (error) {
    logError(
      { route: "PATCH /api/production/projects/[id]/cinematography/actions/[actionId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCHInner);
