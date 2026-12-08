/**
 * POST /api/production/projects/[id]/chat/proposals/[toolCallId]/deny
 *
 * Producer-side denial for a gated assistant action. Mirrors the approve
 * endpoint but does not execute: just records the denial in the
 * AssistantMessage tool result so the UI can render a denied state and
 * the model knows not to retry.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

interface ToolCallRecord {
  id?: string;
  toolCallId?: string;
  toolName: string;
  args?: unknown;
  input?: unknown;
}

interface ToolResultRecord {
  toolCallId: string;
  toolName: string;
  result?: unknown;
  output?: unknown;
}

async function POST_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string; toolCallId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id: projectId, toolCallId } = await params;

  try {
    const recent = await prisma.assistantMessage.findMany({
      where: { projectId, role: "assistant" },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, toolCalls: true, toolResults: true },
    });

    let messageId: string | null = null;
    let toolResults: ToolResultRecord[] = [];
    for (const m of recent) {
      const calls = (m.toolCalls as ToolCallRecord[] | null) ?? [];
      if (calls.some((c) => (c.id ?? c.toolCallId) === toolCallId)) {
        messageId = m.id;
        toolResults = (m.toolResults as ToolResultRecord[] | null) ?? [];
        break;
      }
    }
    if (!messageId) {
      return NextResponse.json(
        { error: "Proposal not found" },
        { status: 404 },
      );
    }

    const target = toolResults.find((r) => r.toolCallId === toolCallId);
    if (!target) {
      return NextResponse.json(
        { error: "Proposal record incomplete" },
        { status: 400 },
      );
    }
    const resultObj = ("result" in target ? target.result : target.output) as Record<string, unknown> | null;
    if (!resultObj || resultObj.__requiresApproval !== true) {
      return NextResponse.json(
        { error: "This tool call did not request approval" },
        { status: 409 },
      );
    }
    if (resultObj.__decision === "approved") {
      return NextResponse.json(
        { error: "Already approved: cannot deny" },
        { status: 409 },
      );
    }
    if (resultObj.__decision === "denied") {
      return NextResponse.json(
        { error: "Already denied" },
        { status: 409 },
      );
    }

    const decidedAt = new Date().toISOString();
    const updatedResults = toolResults.map((r) =>
      r.toolCallId === toolCallId
        ? {
            ...r,
            result: {
              ...resultObj,
              __decision: "denied" as const,
              decidedAt,
            },
          }
        : r,
    );

    await prisma.assistantMessage.update({
      where: { id: messageId },
      data: { toolResults: updatedResults as unknown as object },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError(
      {
        route:
          "POST /api/production/projects/[id]/chat/proposals/[toolCallId]/deny",
      },
      error,
    );
    return NextResponse.json(
      { error: "Denial failed" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
