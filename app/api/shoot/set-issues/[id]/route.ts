import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { planApprovalHoldSync } from "@/lib/shoot-approvals";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const SET_ISSUE_SEVERITIES = ["info", "warning", "safety_critical"] as const;

const UpdateSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  severity: z.enum(SET_ISSUE_SEVERITIES).optional(),
  resolvedAt: z.union([adminDateInputSchema, z.null()]).optional(),
});

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const issue = await prisma.setIssue.findFirst({
      where: { id },
      include: {
        approvalHold: { select: { id: true, resolvedAt: true, reason: true } },
        dpr: { select: { id: true, shootDate: true } },
      },
    });
    if (!issue) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(issue);
  } catch (error) {
    logError({ route: "GET /api/shoot/set-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    const existing = await prisma.setIssue.findFirst({
      where: { id },
      select: {
        id: true,
        projectId: true,
        title: true,
        severity: true,
        resolvedAt: true,
        approvalHoldId: true,
      },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "resolve a set issue",
    );
    if (closedError) return closedError;

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.SetIssueUpdateInput = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.description !== undefined) data.description = body.description;
    if (body.severity !== undefined) data.severity = body.severity;

    // Resolve/unresolve handling. Treat any non-null resolvedAt as a resolve
    // event; if the issue was previously unresolved, stamp the user.
    if (body.resolvedAt !== undefined) {
      if (body.resolvedAt === null) {
        data.resolvedAt = null;
        // PE seam: donor resolvedByUser disconnect becomes the plain
        // resolvedByUserId string column.
        data.resolvedByUserId = null;
      } else {
        data.resolvedAt = new Date(body.resolvedAt);
        if (existing.resolvedAt === null) {
          data.resolvedByUserId = session.id;
        }
      }
    }

    // Resolving the issue clears the ApprovalHold it created, and reopening the
    // issue reopens it. Nothing else in the app writes ApprovalHold.resolvedAt,
    // so without this every safety-critical issue left a hold no producer could
    // clear and a permanent "Safety holds" count on the shoot cockpit.
    const holdPlan = planApprovalHoldSync({
      existingSeverity: existing.severity,
      existingHoldId: existing.approvalHoldId,
      nextSeverity: body.severity,
      resolvedAt:
        body.resolvedAt === undefined
          ? undefined
          : body.resolvedAt === null
            ? null
            : new Date(body.resolvedAt),
    });

    let updated;
    if (holdPlan.kind !== "none") {
      updated = await prisma.$transaction(async (tx) => {
        let createdHoldId: string | null = null;

        if (holdPlan.kind === "create") {
          const hold = await tx.approvalHold.create({
            data: {
              tenantId: session.tenantId,
              projectId: existing.projectId,
              reason: body.title ?? existing.title,
              resolvedAt: holdPlan.resolvedAt,
            },
          });
          createdHoldId = hold.id;
        } else {
          // updateMany, not update: lib/tenant-scope.ts AND-s a tenantId filter
          // onto updateMany, so the hold cannot be reached across tenants even
          // though its id came from an already-scoped findFirst.
          await tx.approvalHold.updateMany({
            where: { id: holdPlan.holdId },
            data: { resolvedAt: holdPlan.resolvedAt },
          });
        }

        return tx.setIssue.update({
          where: { id },
          data: createdHoldId
            ? { ...data, approvalHold: { connect: { id: createdHoldId } } }
            : data,
          include: {
            approvalHold: { select: { id: true, resolvedAt: true } },
            dpr: { select: { id: true, shootDate: true } },
          },
        });
      });
    } else {
      updated = await prisma.setIssue.update({
        where: { id },
        data,
        include: {
          approvalHold: { select: { id: true, resolvedAt: true } },
          dpr: { select: { id: true, shootDate: true } },
        },
      });
    }

    try {
      await logActivity({
        type: "updated",
        description: `Updated set issue: ${updated.title}`,
        projectId: existing.projectId,
        metadata: { action: "update_set_issue", issueId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/shoot/set-issues/[id] (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "PATCH /api/shoot/set-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * DELETE removes the SetIssue but preserves its paired ApprovalHold. Holds
 * are approval doctrine and survive the source record that created them.
 */
async function DELETE_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const existing = await prisma.setIssue.findFirst({
      where: { id },
      select: { id: true, projectId: true, title: true },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "delete a set issue",
    );
    if (closedError) return closedError;

    await prisma.setIssue.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted set issue: ${existing.title}`,
        projectId: existing.projectId,
        metadata: { action: "delete_set_issue", issueId: id },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/shoot/set-issues/[id] (activity)" }, actErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/shoot/set-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
