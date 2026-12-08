/**
 * What the producer already said yes and no to, given back to the assistant.
 *
 * Approving or denying a proposal writes `__decision` and `decidedAt` into the
 * same `AssistantMessage.toolResults` entry the card was rendered from, and
 * until now nothing read them back. The next turn started with no idea what
 * the last one was told. A producer could deny the same removal three times in
 * a row and be offered it a fourth, which is the fastest way to teach someone
 * that the assistant is not listening.
 *
 * The conversation history technically implies the pattern, and the model
 * routinely fails to synthesize it from tool-result JSON scattered across a
 * long thread. A short explicit block at the top of the prompt is what makes
 * it usable.
 *
 * Two views, because they answer different questions:
 *
 *   loadChatProposalFeedback  what happened on THIS project, most recent
 *                             first, with the summary the producer read
 *   loadChatProposalAggregates  how a tool tends to land across the whole
 *                               workspace, which is what catches "they never
 *                               let it send email" before the fourth attempt
 *
 * Both read AssistantMessage through the scoped client, so the aggregate is
 * this workspace's history and no one else's.
 */
import { prisma } from "@/lib/prisma";

interface ToolResultRecord {
  toolCallId: string;
  toolName: string;
  result: unknown;
}

export interface ProposalDecision {
  toolName: string;
  decision: "approved" | "denied";
  summary: string;
  decidedAt: string;
}

/**
 * Decided proposals on one project, most recent first.
 *
 * Scans up to 50 recent assistant messages rather than every message ever
 * written: bounded for a prompt that runs on every turn, and deep enough for
 * a thread anyone is actually working in.
 */
export async function loadChatProposalFeedback(
  projectId: string,
  limit = 10,
): Promise<ProposalDecision[]> {
  const messages = await prisma.assistantMessage.findMany({
    where: { projectId, role: "assistant" },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { toolResults: true },
  });

  const decisions: ProposalDecision[] = [];
  for (const message of messages) {
    const results = (message.toolResults as ToolResultRecord[] | null) ?? [];
    for (const entry of results) {
      if (decisions.length >= limit) return decisions;
      const result = entry.result as Record<string, unknown> | null;
      if (!result || result.__requiresApproval !== true) continue;
      const decision = result.__decision;
      if (decision !== "approved" && decision !== "denied") continue;
      decisions.push({
        toolName: entry.toolName,
        decision,
        summary: typeof result.summary === "string" ? result.summary : "",
        decidedAt: typeof result.decidedAt === "string" ? result.decidedAt : "",
      });
    }
  }
  return decisions;
}

export interface ProposalToolStats {
  toolName: string;
  total: number;
  approved: number;
  denied: number;
  /** 0 to 1. */
  approvalRate: number;
}

/**
 * Per-tool approval rates across the workspace over a recent window.
 *
 * Tools with fewer than three decisions are dropped: one denial is a fact
 * about one proposal, not a pattern, and presenting it as a rate invites the
 * model to over-correct from a single click.
 */
export async function loadChatProposalAggregates(
  params: { lookbackDays?: number; maxMessagesScanned?: number } = {},
): Promise<ProposalToolStats[]> {
  const { lookbackDays = 90, maxMessagesScanned = 500 } = params;
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const messages = await prisma.assistantMessage.findMany({
    where: { role: "assistant", createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: maxMessagesScanned,
    select: { toolResults: true },
  });

  const byTool = new Map<string, { approved: number; denied: number; total: number }>();
  for (const message of messages) {
    const results = (message.toolResults as ToolResultRecord[] | null) ?? [];
    for (const entry of results) {
      const result = entry.result as Record<string, unknown> | null;
      if (!result || result.__requiresApproval !== true) continue;
      const decision = result.__decision;
      if (decision !== "approved" && decision !== "denied") continue;
      const stats = byTool.get(entry.toolName) ?? { approved: 0, denied: 0, total: 0 };
      stats.total += 1;
      if (decision === "approved") stats.approved += 1;
      else stats.denied += 1;
      byTool.set(entry.toolName, stats);
    }
  }

  return [...byTool.entries()]
    .filter(([, stats]) => stats.total >= 3)
    .map(([toolName, stats]) => ({
      toolName,
      total: stats.total,
      approved: stats.approved,
      denied: stats.denied,
      approvalRate: stats.approved / stats.total,
    }))
    .sort((a, b) => b.total - a.total);
}

/**
 * The project block. Empty string when there is nothing decided yet, so a
 * caller can append unconditionally without producing a heading over nothing.
 */
export function formatProposalFeedbackForPrompt(
  decisions: ProposalDecision[],
): string {
  if (decisions.length === 0) return "";

  const lines = decisions
    .map((decision) => {
      const marker = decision.decision === "approved" ? "[approved]" : "[denied]";
      return `  ${marker} ${decision.toolName}: ${decision.summary}`;
    })
    .join("\n");

  return [
    "",
    "DECISIONS ON THIS PROJECT (most recent first):",
    lines,
    "",
    "Read this before proposing. If you are about to propose something close to one that was recently denied, propose a different approach or ask what would make it acceptable. Do not re-propose a denied action unchanged.",
  ].join("\n");
}

/** The workspace block. Same empty-string contract. */
export function formatAggregatesForPrompt(stats: ProposalToolStats[]): string {
  if (stats.length === 0) return "";

  const lines = stats
    .map((stat) => {
      const percent = Math.round(stat.approvalRate * 100);
      return `  ${stat.toolName}: approved ${stat.approved} of ${stat.total} (${percent}%)`;
    })
    .join("\n");

  return [
    "",
    "HOW THIS WORKSPACE USUALLY DECIDES (last 90 days, tools with 3 or more decisions):",
    lines,
    "",
    "A low rate means the producer wants that action handled another way. Say what you would do and why before proposing it again.",
  ].join("\n");
}
