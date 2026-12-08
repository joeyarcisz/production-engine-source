/**
 * What the producer thought of the last few suggestions.
 *
 * `OpportunityAssistantRun.producerAction` has been written by the feedback
 * route since the model existed, and nothing has ever read it. A producer who
 * rejected the last two "send a nurture note" strategies got the same
 * suggestion again on the next run, which is how an assistant teaches someone
 * to stop clicking the button.
 *
 * Reading it back is the whole loop. The compressed summary goes into the
 * strategy prompt so the model can see its own rejected pattern rather than
 * repeat it.
 */
import { prisma } from "@/lib/prisma";

export interface OpportunityPriorDecision {
  id: string;
  decisionMode: string;
  /** "accepted" | "rejected" | "edited" | "ignored" */
  action: string;
  /** ISO timestamp of the producer's decision. */
  actionAt: string;
  summary: {
    /** Strategy headline, when this was a strategy run. */
    headline: string | null;
    /** The move that was suggested, or a draft's subject. */
    recommendedMove: string | null;
    /** "strong" | "steady" | "watch" | "weak", for strategy runs. */
    tone: string | null;
    /** Draft subject line, when this was a draft_followup run. */
    subject: string | null;
  };
}

/**
 * The producer's recent decisions on one opportunity, newest first.
 *
 * Only runs the producer actually acted on are returned: an untouched run says
 * nothing about what they wanted. Truncation is deliberate and generous, since
 * this lands in a prompt and a full prior narrative would crowd out the
 * current one.
 */
export async function loadOpportunityPriorDecisions(params: {
  opportunityId: string;
  decisionMode: string;
  limit?: number;
}): Promise<OpportunityPriorDecision[]> {
  const { opportunityId, decisionMode, limit = 5 } = params;

  const rows = await prisma.opportunityAssistantRun.findMany({
    where: {
      opportunityId,
      decisionMode,
      producerAction: { in: ["accepted", "rejected", "edited", "ignored"] },
    },
    orderBy: { producerActionAt: "desc" },
    take: limit,
    select: {
      id: true,
      decisionMode: true,
      producerAction: true,
      producerActionAt: true,
      output: true,
    },
  });

  const decisions: OpportunityPriorDecision[] = [];
  for (const row of rows) {
    if (!row.producerAction || !row.producerActionAt) continue;
    decisions.push({
      id: row.id,
      decisionMode: row.decisionMode,
      action: row.producerAction,
      actionAt: row.producerActionAt.toISOString(),
      summary: summarizeOutput(row.output),
    });
  }
  return decisions;
}

/**
 * The few fields worth carrying forward from a past run's output.
 *
 * `output` is a Json column written by more than one decision mode and by
 * older code, so every field is checked rather than assumed. A malformed row
 * summarizes to nulls instead of throwing: one bad historical row must not
 * take down the strategy the producer is asking for now.
 */
function summarizeOutput(output: unknown): OpportunityPriorDecision["summary"] {
  const empty: OpportunityPriorDecision["summary"] = {
    headline: null,
    recommendedMove: null,
    tone: null,
    subject: null,
  };
  if (!output || typeof output !== "object" || Array.isArray(output)) return empty;
  const record = output as Record<string, unknown>;
  return {
    headline: typeof record.headline === "string" ? record.headline.slice(0, 160) : null,
    recommendedMove:
      typeof record.recommendedMove === "string"
        ? record.recommendedMove.slice(0, 200)
        : null,
    tone: typeof record.tone === "string" ? record.tone : null,
    subject: typeof record.subject === "string" ? record.subject.slice(0, 120) : null,
  };
}
