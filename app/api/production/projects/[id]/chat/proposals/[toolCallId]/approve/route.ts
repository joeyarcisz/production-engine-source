/**
 * POST /api/production/projects/[id]/chat/proposals/[toolCallId]/approve
 *
 * Executes a stored gated assistant proposal under the producer's current
 * authenticated session, then persists the decision and execution result in
 * the same AssistantMessage record rendered by ApprovalCard.
 */
import { NextResponse } from "next/server";
import {
  executeApprovedAssistantAction,
  isGatedToolName,
} from "@/lib/assistant-approval-executors";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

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

async function findMessageByToolCallId(projectId: string, toolCallId: string) {
  const recent = await prisma.assistantMessage.findMany({
    where: { projectId, role: "assistant" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, toolCalls: true, toolResults: true },
  });

  for (const message of recent) {
    const toolCalls =
      (message.toolCalls as ToolCallRecord[] | null | undefined) ?? [];
    if (!toolCalls.some((call) => (call.id ?? call.toolCallId) === toolCallId)) continue;
    return {
      messageId: message.id,
      toolCalls,
      toolResults:
        (message.toolResults as ToolResultRecord[] | null | undefined) ?? [],
    };
  }
  return null;
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; toolCallId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id: projectId, toolCallId } = await params;
  try {
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const found = await findMessageByToolCallId(projectId, toolCallId);
    if (!found) {
      return NextResponse.json(
        { error: "Proposal not found" },
        { status: 404 },
      );
    }

    const { messageId, toolCalls, toolResults } = found;
    const call = toolCalls.find(
      (candidate) => (candidate.id ?? candidate.toolCallId) === toolCallId,
    );
    const result = toolResults.find(
      (candidate) => candidate.toolCallId === toolCallId,
    );
    if (!call || !result) {
      return NextResponse.json(
        { error: "Proposal record incomplete" },
        { status: 400 },
      );
    }

    const proposal = ("result" in result ? result.result : result.output) as Record<string, unknown> | null;
    if (!proposal || proposal.__requiresApproval !== true) {
      return NextResponse.json(
        { error: "This tool call did not request approval" },
        { status: 409 },
      );
    }
    if (proposal.__decision === "approved") {
      return NextResponse.json(
        { error: "Already approved" },
        { status: 409 },
      );
    }
    if (proposal.__decision === "denied") {
      return NextResponse.json(
        { error: "Already denied" },
        { status: 409 },
      );
    }
    if (!isGatedToolName(call.toolName)) {
      return NextResponse.json(
        {
          error: `Tool ${call.toolName} is not gated and cannot be approved here`,
        },
        { status: 400 },
      );
    }

    if (!("args" in call)) call.args = call.input;
    const proposedPayload = proposal.proposedPayload ?? call.args;
    let executionResult: unknown;
    try {
      executionResult = await executeApprovedAssistantAction(
        {
          projectId,
          baseUrl: new URL(request.url).origin,
          cookieHeader: request.headers.get("cookie") ?? undefined,
        },
        call.toolName,
        proposedPayload,
      );
    } catch (error) {
      logError(
        {
          route:
            "POST /api/production/projects/[id]/chat/proposals/[toolCallId]/approve (execute)",
          toolName: call.toolName,
        },
        error,
      );
      return NextResponse.json(
        { error: "The approved action failed to run. Please try again." },
        { status: 500 },
      );
    }

    const decidedAt = new Date().toISOString();
    const updatedResults = toolResults.map((candidate) =>
      candidate.toolCallId === toolCallId
        ? {
            ...candidate,
            result: {
              ...proposal,
              __decision: "approved" as const,
              decidedAt,
              executionResult,
            },
          }
        : candidate,
    );

    await prisma.assistantMessage.update({
      where: { id: messageId },
      data: { toolResults: updatedResults as unknown as object },
    });

    return NextResponse.json({
      ok: true,
      toolName: call.toolName,
      result: executionResult,
    });
  } catch (error) {
    logError(
      {
        route:
          "POST /api/production/projects/[id]/chat/proposals/[toolCallId]/approve",
      },
      error,
    );
    return NextResponse.json(
      { error: "Approval failed" },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);
