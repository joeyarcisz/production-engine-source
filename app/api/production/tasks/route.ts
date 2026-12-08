import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { attachTaskAssignees } from "@/lib/task-assignees";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const assigneeId = searchParams.get("assigneeId");
    const projectId = searchParams.get("projectId");
    const priority = searchParams.get("priority");
    const department = searchParams.get("department");
    const category = searchParams.get("category");
    const dueBefore = searchParams.get("dueBefore");
    const dueAfter = searchParams.get("dueAfter");
    const scope = searchParams.get("scope"); // "all" | "project" | "internal"
    const criticalOnly = searchParams.get("criticalOnly") === "true";

    const where: Record<string, unknown> = {};

    if (status) where.status = status;
    if (assigneeId) where.assigneeId = assigneeId;
    if (priority) where.priority = priority;
    if (department) where.department = department;
    if (category) where.category = category;
    if (criticalOnly) {
      where.OR = [{ isCritical: true }, { priority: "critical" }];
    }

    // Scope filtering
    const boardWhere: Record<string, unknown> = {};
    if (projectId) {
      boardWhere.projectId = projectId;
    } else if (scope === "internal") {
      boardWhere.projectId = null;
    } else if (scope === "project") {
      boardWhere.projectId = { not: null };
    }
    if (Object.keys(boardWhere).length > 0) {
      where.board = boardWhere;
    }

    if (dueBefore || dueAfter) {
      const dateFilter: Record<string, Date> = {};
      if (dueBefore) dateFilter.lte = new Date(dueBefore);
      if (dueAfter) dateFilter.gte = new Date(dueAfter);
      where.dueDate = dateFilter;
    }

    const tasks = await prisma.task.findMany({
      where,
      orderBy: [
        { dueDate: { sort: "asc", nulls: "last" } },
        { position: "asc" },
      ],
      include: {
        // PE seam: donor Task.assignee (AdminUser relation) resolves via
        // attachTaskAssignees below (assigneeId is a plain user-id column).
        _count: { select: { checklist: true } },
        board: {
          select: {
            id: true,
            projectId: true,
            // PE seam: donor Project.title is Project.name here (module 3).
            project: { select: { id: true, name: true } },
          },
        },
      },
    });

    const withAssignees = await attachTaskAssignees(tasks);
    return NextResponse.json(
      withAssignees.map((t) => ({
        ...t,
        board: {
          ...t.board,
          project: t.board.project
            ? { id: t.board.project.id, title: t.board.project.name }
            : null,
        },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/tasks" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
