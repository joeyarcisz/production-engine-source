import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import {
  authorizeRequest,
  assertProjectTenant,
  getSessionUserFromRequest,
} from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { assertDprWritable } from "@/lib/dpr-lock";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const SET_ISSUE_SEVERITIES = ["info", "warning", "safety_critical"] as const;

const CreateSchema = z.object({
  projectId: z.string().min(1),
  dprId: z.string().optional(),
  severity: z.enum(SET_ISSUE_SEVERITIES),
  title: z.string().min(1),
  description: z.string().optional(),
  occurredAt: adminDateInputSchema.optional(),
});

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CreateSchema.parse(await request.json());
    const ownershipError = await assertProjectTenant(
      body.projectId,
      session.tenantId,
    );
    if (ownershipError) return ownershipError;

    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "log a set issue",
    );
    if (closedError) return closedError;

    const lockError = await assertDprWritable(
      body.dprId,
      session.tenantId,
      body.projectId,
    );
    if (lockError) return lockError;

    const baseData = {
      // tenantId set from session and re-stamped by the Prisma extension
      // as defense-in-depth.
      tenantId: session.tenantId,
      projectId: body.projectId,
      dprId: body.dprId ?? null,
      severity: body.severity,
      title: body.title,
      description: body.description ?? null,
      occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
    };

    let issue;
    if (body.severity === "safety_critical") {
      issue = await prisma.$transaction(async (tx) => {
        const created = await tx.setIssue.create({ data: baseData });
        const hold = await tx.approvalHold.create({
          data: {
            tenantId: session.tenantId,
            projectId: body.projectId,
            reason: body.title,
          },
        });
        return tx.setIssue.update({
          where: { id: created.id },
          data: { approvalHoldId: hold.id },
          include: {
            approvalHold: true,
            dpr: { select: { id: true, shootDate: true } },
          },
        });
      });
    } else {
      issue = await prisma.setIssue.create({
        data: baseData,
        include: {
          approvalHold: { select: { id: true, resolvedAt: true } },
          dpr: { select: { id: true, shootDate: true } },
        },
      });
    }

    try {
      await logActivity({
        type: "created",
        description: `Logged ${body.severity} set issue: ${body.title}`,
        projectId: body.projectId,
        metadata: {
          action: "create_set_issue",
          issueId: issue.id,
          severity: body.severity,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/set-issues (activity)" }, actErr);
    }

    return NextResponse.json(issue, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/shoot/set-issues" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const dprId = url.searchParams.get("dprId") ?? undefined;
  const severity = url.searchParams.get("severity") ?? undefined;
  const resolvedParam = url.searchParams.get("resolved");
  const since = url.searchParams.get("since") ?? undefined;

  const resolvedFilter =
    resolvedParam === "true"
      ? { resolvedAt: { not: null } }
      : resolvedParam === "false"
        ? { resolvedAt: null }
        : {};

  try {
    const issues = await prisma.setIssue.findMany({
      where: {
        ...(projectId ? { projectId } : { project: { deletedAt: null } }),
        ...(dprId ? { dprId } : {}),
        ...(severity
          ? { severity: severity as (typeof SET_ISSUE_SEVERITIES)[number] }
          : {}),
        ...resolvedFilter,
        ...(since ? { occurredAt: { gte: new Date(since) } } : {}),
      },
      include: {
        approvalHold: { select: { id: true, resolvedAt: true } },
        dpr: { select: { id: true, shootDate: true } },
      },
      orderBy: { occurredAt: "desc" },
      take: 200,
    });
    return NextResponse.json(issues);
  } catch (error) {
    logError({ route: "GET /api/shoot/set-issues" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
