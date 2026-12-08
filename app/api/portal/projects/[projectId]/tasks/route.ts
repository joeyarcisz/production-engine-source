import { withPortalRoute } from "@/lib/portal-route";
import { requireTenant } from "@/lib/tenant-context";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientSession, hasProjectAccess } from "@/lib/client-auth";
import { logError } from "@/lib/logger";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { projectId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const tasks = await prisma.portalTask.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });

    const fromGlm = tasks.filter((t) => t.assignedTo === "client");
    const clientRequests = tasks.filter((t) => t.createdBy === "client");

    return NextResponse.json({ fromGlm, clientRequests });
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const session = await getClientSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { projectId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    if (!body.title?.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const createdByName = session.type === "user" ? session.user.name : "Guest";

    const task = await prisma.portalTask.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        title: body.title.trim(),
        description: body.description?.trim() || null,
        createdBy: "client",
        createdByName,
        assignedTo: "producer",
      },
    });

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        type: "new_task",
        message: `${createdByName} created a new request: "${task.title}"`,
        forAdmin: true,
      },
    });

    return NextResponse.json(task, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/portal/projects/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withPortalRoute(GET_inner);
export const POST = withPortalRoute(POST_inner);
