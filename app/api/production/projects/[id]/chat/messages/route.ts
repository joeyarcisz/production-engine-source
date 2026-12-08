/**
 * Per-project assistant chat: history management.
 *
 * GET: list stored messages for a project (oldest first, capped to newest rows).
 *      Used on mount to hydrate the chat panel.
 * DELETE: clear the thread. The producer can start fresh whenever they
 *         want; there is currently only one thread per project.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  try {
    const { id: projectId } = await params;
    const requestedLimit = Number(new URL(req.url).searchParams.get("limit"));
    const limit =
      Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(Math.floor(requestedLimit), 200)
        : 200;
    const messages = await prisma.assistantMessage.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return NextResponse.json({ messages: messages.reverse() });
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/chat/messages" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  try {
    const { id: projectId } = await params;
    const { count } = await prisma.assistantMessage.deleteMany({
      where: { projectId },
    });
    return NextResponse.json({ ok: true, cleared: count });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/chat/messages" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const DELETE = withTenantRoute(DELETE_inner);
