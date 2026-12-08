import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { Prisma, WrapIssueSeverity } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { isWorkspaceMember } from "@/lib/owner-user";

const ISSUE_SEVERITIES: readonly WrapIssueSeverity[] = [
  "low",
  "medium",
  "high",
] as const;

const UpdateSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  severity: z
    .enum(
      ISSUE_SEVERITIES as unknown as [WrapIssueSeverity, ...WrapIssueSeverity[]],
    )
    .optional(),
  ownerUserId: z.string().nullable().optional(),
});

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const issue = await prisma.openIssue.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!issue) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(issue);
  } catch (error) {
    logError({ route: "GET /api/wrap/open-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.openIssue.findFirst({
      where: { id },
      select: { id: true, projectId: true, title: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.OpenIssueUpdateInput = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.description !== undefined) data.description = body.description;
    if (body.severity !== undefined) data.severity = body.severity;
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

    if (body.ownerUserId !== undefined) {
      data.ownerUserId = body.ownerUserId;
    }

    const updated = await prisma.openIssue.update({
      where: { id },
      data,
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated wrap issue: ${existing.title}`,
        projectId: existing.projectId,
        metadata: { action: "update_open_issue", issueId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/wrap/open-issues/[id] (activity)" }, actErr);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/wrap/open-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.openIssue.findFirst({
      where: { id },
      select: { id: true, projectId: true, title: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.openIssue.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted wrap issue: ${existing.title}`,
        projectId: existing.projectId,
        metadata: { action: "delete_open_issue", issueId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/wrap/open-issues/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/open-issues/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
