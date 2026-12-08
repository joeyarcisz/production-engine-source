import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { NextRequest, NextResponse } from "next/server";
import { authorizeRequest, assertProjectTenant, getSessionUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId } = await params;

    const tasks = await prisma.portalTask.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    });

    const clientRequests = tasks.filter((t) => t.createdBy === "client");
    const assignedToClient = tasks.filter((t) => t.assignedTo === "client");

    return NextResponse.json({ clientRequests, assignedToClient });
  } catch (error) {
    logError({ route: "GET /api/admin/portal/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> }
) {
  try {
    const authError = await authorizeRequest();
    if (authError) return authError;

    const { projectId } = await params;

    const body = await request.json();
    const { title, description, priority, dueDate } = body;

    if (!title || typeof title !== "string" || !title.trim()) {
      return NextResponse.json(
        { error: "Title is required" },
        { status: 400 }
      );
    }

    const adminUser = await getSessionUser();
    if (!adminUser) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const ownershipError = await assertProjectTenant(projectId, adminUser.tenantId);
    if (ownershipError) return ownershipError;
    const adminName = adminUser.name || "Production";

    const task = await prisma.portalTask.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        title: title.trim(),
        description: description || null,
        priority: priority || "normal",
        dueDate: dueDate ? new Date(dueDate) : null,
        createdBy: "producer",
        createdByName: adminName,
        assignedTo: "client",
      },
    });

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        forAdmin: false,
        type: "new_task",
        message: `Production assigned you a new task: "${task.title}"`,
      },
    });

    return NextResponse.json(task, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/admin/portal/[projectId]/tasks" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
