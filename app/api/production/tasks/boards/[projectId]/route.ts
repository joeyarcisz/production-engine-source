import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { requireTenant } from "@/lib/tenant-context";
import { DEFAULT_COLUMNS } from "@/lib/production-types";
import { attachTaskAssignees } from "@/lib/task-assignees";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const board = await prisma.taskBoard.findFirst({
      where: { projectId },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true } },
        tasks: {
          orderBy: [{ status: "asc" }, { position: "asc" }],
          include: {
            // PE seam: donor assignee include resolves via attachTaskAssignees.
            checklist: { orderBy: { position: "asc" } },
          },
        },
      },
    });

    if (!board) {
      const project = await prisma.project.findFirst({
        where: { id: projectId },
        select: { id: true, name: true },
      });

      if (!project) {
        return NextResponse.json({ error: "Project not found" }, { status: 404 });
      }

      return NextResponse.json({
        needsSetup: true,
        // PE seam: donor payload keeps the project `title` key.
        project: { id: project.id, title: project.name },
        columns: DEFAULT_COLUMNS,
        tasks: [],
      });
    }

    return NextResponse.json({
      ...board,
      project: board.project
        ? { id: board.project.id, title: board.project.name }
        : null,
      tasks: await attachTaskAssignees(board.tasks),
    });
  } catch (error) {
    logError({ route: "GET /api/production/tasks/boards/[projectId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId } = await params;

    const project = await prisma.project.findFirst({ where: { id: projectId } });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(projectId, "set up a task board");
    if (closed) return closed;

    const existing = await prisma.taskBoard.findFirst({ where: { projectId } });
    if (existing) {
      return NextResponse.json({ error: "Task board already exists" }, { status: 409 });
    }

    // Board is created empty here; tasks are owned by the project workflow
    // surfaces where the work actually happens, not by a global template editor.
    const board = await prisma.taskBoard.create({
      data: { tenantId: requireTenant().tenantId, projectId },
    });

    const fullBoard = await prisma.taskBoard.findFirst({
      where: { id: board.id },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true } },
        tasks: {
          orderBy: [{ status: "asc" }, { position: "asc" }],
          include: {
            // PE seam: donor assignee include resolves via attachTaskAssignees.
            checklist: { orderBy: { position: "asc" } },
          },
        },
      },
    });

    return NextResponse.json(
      fullBoard
        ? {
            ...fullBoard,
            project: fullBoard.project
              ? { id: fullBoard.project.id, title: fullBoard.project.name }
              : null,
            tasks: await attachTaskAssignees(fullBoard.tasks),
          }
        : fullBoard,
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/tasks/boards/[projectId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
