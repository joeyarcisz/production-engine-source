import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { isWorkspaceMember } from "@/lib/owner-user";
import type {
  Prisma,
  WrapIssueSeverity,
  WrapIssueStatus,
} from "@prisma/client";

const ISSUE_SEVERITIES: readonly WrapIssueSeverity[] = [
  "low",
  "medium",
  "high",
] as const;

const ISSUE_STATUSES: readonly WrapIssueStatus[] = [
  "open",
  "resolved",
  "deferred",
] as const;

const CreateSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  severity: z.enum(
    ISSUE_SEVERITIES as unknown as [WrapIssueSeverity, ...WrapIssueSeverity[]],
  ),
  ownerUserId: z.string().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = CreateSchema.parse(await request.json());

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // Owner names a person on THIS workspace. The column is free-form text as
    // far as Postgres is concerned, so the picker alone does not make that
    // true: a hand-rolled request would still land a stranger's id, or the
    // typed name the old free-text box collected.
    if (body.ownerUserId && !(await isWorkspaceMember(body.ownerUserId))) {
      return NextResponse.json(
        { error: "Owner must be an active member of this workspace" },
        { status: 400 },
      );
    }

    const issue = await prisma.openIssue.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        title: body.title,
        description: body.description ?? null,
        severity: body.severity,
        // ownerUserId is a bare column, not a relation: there is no `ownerUser`
        // to connect. Prisma rejects the unknown argument at runtime, and a
        // conditional spread hides that from the compiler.
        ...(body.ownerUserId ? { ownerUserId: body.ownerUserId } : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Opened wrap issue: ${body.title}`,
        projectId: body.projectId,
        metadata: {
          action: "create_open_issue",
          issueId: issue.id,
          severity: body.severity,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/wrap/open-issues (activity)" }, actErr);
    }

    return NextResponse.json(issue, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/open-issues" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const statusParam = url.searchParams.get("status") ?? undefined;
  const severityParam = url.searchParams.get("severity") ?? undefined;

  const status =
    statusParam && ISSUE_STATUSES.includes(statusParam as WrapIssueStatus)
      ? (statusParam as WrapIssueStatus)
      : undefined;
  const severity =
    severityParam &&
    ISSUE_SEVERITIES.includes(severityParam as WrapIssueSeverity)
      ? (severityParam as WrapIssueSeverity)
      : undefined;

  try {
    const where: Prisma.OpenIssueWhereInput = {
      ...(projectId
        ? { projectId }
        : { project: { deletedAt: null } }),
      ...(status ? { status } : {}),
      ...(severity ? { severity } : {}),
    };

    const issues = await prisma.openIssue.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json(issues);
  } catch (error) {
    logError({ route: "GET /api/wrap/open-issues" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
