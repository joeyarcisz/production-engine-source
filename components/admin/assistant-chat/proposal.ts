/**
 * Shared proposal-card types and readers for the Assistant Producer
 * chat surface.
 *
 * Gated tools (send_email, remove_crew_member, remove_equipment, etc.)
 * return `{ __requiresApproval: true, ... }` from their execute() instead
 * of running directly. Both the in-thread AssistantChatPanel and the
 * project-header AssistantResponseStrip render those proposals as
 * approval cards. Producer clicks the card's Run/Skip; that fires a
 * server-side POST to /chat/proposals/[toolCallId]/approve|deny which
 * runs the real executor under the producer's session.
 *
 * The readers below are pure and live here (not co-located with the
 * card component) so they can be unit-tested under node-only vitest.
 */

export interface ProposalReasoning {
  whyNow: string | null;
  risk: "low" | "medium" | "high" | null;
  evidence: string[] | null;
  affectedRecords: string[] | null;
  rollbackHint: string | null;
  followUp: string | null;
}

export interface GatedProposal {
  actionClass: string;
  summary: string;
  proposedPayload: unknown;
  reasoning: ProposalReasoning | null;
  decision?: "approved" | "denied";
  executionResult?: unknown;
}

function readStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((e): e is string => typeof e === "string")) return null;
  return value;
}

export function readReasoning(value: unknown): ProposalReasoning | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const risk =
    r.risk === "low" || r.risk === "medium" || r.risk === "high"
      ? r.risk
      : null;
  return {
    whyNow: typeof r.whyNow === "string" ? r.whyNow : null,
    risk,
    evidence: readStringArray(r.evidence),
    affectedRecords: readStringArray(r.affectedRecords),
    rollbackHint:
      typeof r.rollbackHint === "string" ? r.rollbackHint : null,
    followUp: typeof r.followUp === "string" ? r.followUp : null,
  };
}

export function reasoningHasContent(
  r: ProposalReasoning | null,
): r is ProposalReasoning {
  if (!r) return false;
  return Boolean(
    r.whyNow ||
      r.risk ||
      (r.evidence && r.evidence.length > 0) ||
      (r.affectedRecords && r.affectedRecords.length > 0) ||
      r.rollbackHint ||
      r.followUp,
  );
}

export function readProposal(output: unknown): GatedProposal | null {
  if (!output || typeof output !== "object") return null;
  const o = output as Record<string, unknown>;
  if (o.__requiresApproval !== true) return null;
  return {
    actionClass: typeof o.actionClass === "string" ? o.actionClass : "unknown",
    summary: typeof o.summary === "string" ? o.summary : "",
    proposedPayload: o.proposedPayload,
    reasoning: readReasoning(o.reasoning),
    decision:
      o.__decision === "approved" || o.__decision === "denied"
        ? o.__decision
        : undefined,
    executionResult: o.executionResult,
  };
}

/**
 * Summarizes the most recent assistant turn for the project-header
 * response strip: concatenated text, tool-call count, and any
 * still-undecided approval cards. Pure over a loose UIMessage shape
 * so it's testable with plain object fixtures (no @ai-sdk import).
 */
export interface AssistantSummary {
  text: string;
  toolCallCount: number;
  pendingApprovals: Array<{
    toolCallId: string;
    toolName: string;
    proposal: GatedProposal;
  }>;
}

interface MessagePartLike {
  type?: string;
  text?: string;
  toolName?: string;
  toolCallId?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
}

interface MessageLike {
  role?: string;
  parts?: MessagePartLike[];
}

export function extractAssistantSummary(
  message: MessageLike | undefined | null,
): AssistantSummary {
  if (!message || message.role !== "assistant") {
    return { text: "", toolCallCount: 0, pendingApprovals: [] };
  }
  const parts = message.parts ?? [];
  let text = "";
  let toolCallCount = 0;
  const pendingApprovals: AssistantSummary["pendingApprovals"] = [];

  for (const part of parts) {
    const type = part.type;
    if (type === "text") {
      if (typeof part.text === "string") {
        text += (text ? "\n" : "") + part.text;
      }
      continue;
    }
    if (
      typeof type === "string" &&
      (type.startsWith("tool-") || type === "dynamic-tool")
    ) {
      toolCallCount += 1;
      const toolName =
        type === "dynamic-tool"
          ? (part.toolName ?? "tool")
          : type.replace(/^tool-/, "");
      const toolCallId = part.toolCallId;
      const proposal = readProposal(part.output);
      if (proposal && toolCallId && !proposal.decision) {
        pendingApprovals.push({ toolCallId, toolName, proposal });
      }
    }
  }

  return { text, toolCallCount, pendingApprovals };
}
