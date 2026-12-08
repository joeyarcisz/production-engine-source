import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const ResolveSchema = z.object({
  status: z.enum(["resolved", "deferred"]),
});

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const body = ResolveSchema.parse(await request.json());

    const existing = await prisma.openIssue.findFirst({
      where: { id },
      select: { id: true, projectId: true, title: true, status: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (existing.status === "resolved" || existing.status === "deferred") {
      return NextResponse.json({ error: "Already resolved" }, { status: 409 });
    }

    const updated = await prisma.openIssue.update({
      where: { id },
      data: {
        status: body.status,
        resolvedAt: new Date(),
        resolvedByUserId: session.id,
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `${body.status === "resolved" ? "Resolved" : "Deferred"} wrap issue: ${existing.title}`,
        projectId: existing.projectId,
        metadata: {
          action: "resolve_open_issue",
          issueId: id,
          resolution: body.status,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/open-issues/[id]/resolve (activity)" },
        actErr,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/open-issues/[id]/resolve" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
