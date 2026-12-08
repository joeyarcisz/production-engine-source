/**
 * A real strategy read on an opportunity.
 *
 * What this replaces mattered, so it is worth stating. The "Suggest Next Move"
 * button posted to /api/people/opportunities/[id]/strategy, which returned
 * `opportunity.nextAction` (the producer's own note, handed back), recorded it
 * as an assistant run, and refreshed the page. Nothing rendered the run, and
 * the page's own intelligence panel is computed deterministically from data
 * the button never touched, so the display was identical before and after.
 * The producer clicked, waited, and watched nothing happen, while a row was
 * written every time.
 *
 * The deterministic read in lib/opportunity-intelligence.ts is genuinely good
 * and is not being replaced: it goes into the packet as a baseline so the model
 * starts from the same facts the producer is looking at, then adds the things
 * rules cannot see. The actual thread content. The producer's hand-written
 * notes. Which of the assistant's own past suggestions they rejected.
 *
 * PE seam: everything the donor hardcoded about one company is tenant data
 * here. The company name comes from TenantConfig, the money columns are
 * integer cents, and the stage enum is mapped through lib/people/opportunity-stage.
 */
import { generateText } from "ai";
import { z } from "zod";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { loadOpportunityPriorDecisions } from "@/lib/opportunity-feedback";
import {
  getOpportunityIntelligence,
  type OpportunityIntelligenceInput,
} from "@/lib/opportunity-intelligence";
import { fromPeOpportunityStage } from "@/lib/people/opportunity-stage";
import { prisma } from "@/lib/prisma";

const MODEL = "anthropic/claude-sonnet-4.6";

export class OpportunityAIError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "OpportunityAIError";
    this.status = status;
  }
}

const strategyToolSchema = z.object({
  headline: z
    .string()
    .min(1)
    .describe("One short line capturing the current state of the deal."),
  narrative: z
    .string()
    .min(1)
    .describe(
      "2 to 4 sentences explaining what is actually going on with this opportunity right now, in plain language.",
    ),
  recommendedMove: z
    .string()
    .min(1)
    .describe("One concrete next move, specific enough to act on. Not generic."),
  openQuestions: z
    .array(z.string().min(1))
    .max(4)
    .describe(
      "Up to 4 short questions the producer should resolve to keep the deal moving.",
    ),
  tone: z
    .enum(["strong", "steady", "watch", "weak"])
    .describe("Overall health signal across momentum, fit, and engagement."),
});

export type OpportunityStrategy = z.infer<typeof strategyToolSchema>;

/**
 * The system prompt, built around the workspace's own name.
 *
 * The rules about what a strategy IS are the valuable part and are kept
 * verbatim in spirit: read the deal, not the form fields; a move tied to this
 * recipient and this project; concrete open questions; say plainly when a deal
 * is dead. The house-style rules exist because a client-adjacent suggestion
 * that reads like generated text is worse than none.
 */
function buildStrategySystemPrompt(companyName: string): string {
  return `You read sales opportunities for a commercial video production company called ${companyName}. The producer is making relationship-driven sales decisions, not running paid-funnel lead automation.

## Voice
- Terse, professional, warm. No fluff.
- No em dashes. Use commas, or restructure the sentence.
- No emojis.
- Write as the production company, not a solo operator. Say "${companyName}" or "the company", not "I".
- Use the producer's own vocabulary for their craft when they have used it.

## What a strategy looks like
- A real read on where the deal actually is, not a recap of the form fields.
- A specific next move tied to this recipient, this project shape, and the current proposal state. Never "follow up next week".
- Open questions are concrete. "Is the budget range a soft ceiling or a hard cap?", not "Get more details".
- If the deal looks dead, say so plainly and recommend nurture or close.
- If a prior decision pattern is visible, meaning the producer rejected earlier suggestions, do not repeat that pattern.

## The producer's hand-written notes are the primary signal

The user message carries two kinds of notes the producer typed themselves: notes on the opportunity, and notes on the contact record. These are their actual read on the situation, in their own words. Weight them heavily. If the producer wrote "longtime family connection", that outranks a deterministic baseline tag reading "Low context". If they wrote a project specific such as "half day shoot, b-roll and drone, homepage plus social cuts", name those specifics in the narrative and the recommended move.

The deterministic baseline is a sanity check, not gospel. The producer's typed notes win when the two conflict.

Call the strategy tool with the structured output. Do not add prose outside the tool call.`;
}

/** The intelligence packet, from PE's columns to the rules engine's shape. */
function toIntelligenceInput(opportunity: {
  title: string;
  company: string | null;
  stage: Parameters<typeof fromPeOpportunityStage>[0];
  valueLowCents: number | null;
  valueHighCents: number | null;
  lastTouch: Date | null;
  nextAction: string | null;
  priority: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  contact: {
    name: string;
    company: string | null;
    stage: string;
    lastContact: Date | null;
    nextAction: string | null;
    notes: string | null;
  } | null;
  activities: { type: string; description: string; createdAt: Date }[];
  estimates: {
    status: string;
    totalCents: number;
    updatedAt: Date;
    clientRespondedAt: Date | null;
  }[];
  briefs: {
    status: string;
    intakeStage: string | null;
    projectType: string | null;
    projectTypeHint: string | null;
    summary: string | null;
    updatedAt: Date;
  }[];
}): OpportunityIntelligenceInput {
  return {
    title: opportunity.title,
    company: opportunity.company ?? opportunity.contact?.company ?? null,
    stage: fromPeOpportunityStage(opportunity.stage),
    // PE seam (C2): the columns are integer cents; the rules engine reads
    // dollars. Divide exactly once, here.
    estimatedValueLow:
      opportunity.valueLowCents == null ? null : opportunity.valueLowCents / 100,
    estimatedValueHigh:
      opportunity.valueHighCents == null ? null : opportunity.valueHighCents / 100,
    lastTouch: opportunity.lastTouch?.toISOString() ?? null,
    nextAction: opportunity.nextAction,
    priority: opportunity.priority,
    notes: opportunity.notes,
    createdAt: opportunity.createdAt.toISOString(),
    updatedAt: opportunity.updatedAt.toISOString(),
    contact: opportunity.contact
      ? {
          name: opportunity.contact.name,
          company: opportunity.contact.company,
          stage: opportunity.contact.stage,
          lastContact: opportunity.contact.lastContact?.toISOString() ?? null,
          nextAction: opportunity.contact.nextAction,
          notes: opportunity.contact.notes,
        }
      : null,
    activities: opportunity.activities.map((activity) => ({
      type: activity.type,
      description: activity.description,
      createdAt: activity.createdAt.toISOString(),
    })),
    estimates: opportunity.estimates.map((estimate) => ({
      status: estimate.status,
      total: estimate.totalCents / 100,
      updatedAt: estimate.updatedAt.toISOString(),
      clientRespondedAt: estimate.clientRespondedAt?.toISOString() ?? null,
    })),
    briefs: opportunity.briefs.map((brief) => ({
      status: brief.status,
      intakeStage: brief.intakeStage,
      projectType: brief.projectType,
      projectTypeHint: brief.projectTypeHint,
      summary: brief.summary,
      updatedAt: brief.updatedAt.toISOString(),
    })),
  };
}

/**
 * Read one opportunity and persist the result as an assistant run.
 *
 * Must be called inside a tenant scope: every read here is tenant-scoped and
 * the run is written with the opportunity's own tenantId.
 */
export async function runOpportunityStrategy(params: {
  opportunityId: string;
  userPrompt?: string;
}): Promise<{ runId: string; strategy: OpportunityStrategy }> {
  const opportunity = await prisma.opportunity.findFirst({
    where: { id: params.opportunityId, deletedAt: null },
    include: {
      contact: true,
      activities: { orderBy: { createdAt: "desc" }, take: 20 },
      messages: { orderBy: { createdAt: "desc" }, take: 10 },
      estimates: { orderBy: { updatedAt: "desc" }, take: 5 },
      briefs: { orderBy: { updatedAt: "desc" }, take: 5 },
    },
  });
  if (!opportunity) {
    throw new OpportunityAIError("Opportunity not found", 404);
  }

  // The stored opportunity, contact, and message data is prior business
  // record, not freshly typed for this call, so only the producer's own
  // note typed for this run is gated.
  if (params.userPrompt) {
    const gate = await gateRequestWithJev({
      purpose: "suggest a next move on a sales opportunity from the producer's note",
      request: params.userPrompt,
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      throw new OpportunityAIError(gate.message, 422);
    }
  }

  const baseline = getOpportunityIntelligence(toIntelligenceInput(opportunity));
  const priorDecisions = await loadOpportunityPriorDecisions({
    opportunityId: opportunity.id,
    decisionMode: "strategy",
    limit: 5,
  });

  // PE seam (C8): the workspace's name is TenantConfig data, never a literal.
  const config = await prisma.tenantConfig.findFirst({
    select: { companyName: true },
  });
  const companyName = config?.companyName?.trim() || "the company";

  // Oldest first, so the model reads the conversation in the order it happened.
  const recentThread = opportunity.messages
    .slice()
    .reverse()
    .map((message) => {
      const when = message.sentAt ?? message.receivedAt;
      const tag = message.direction === "outbound" ? "OUT" : "IN";
      const stamp = when ? when.toISOString().slice(0, 16) : "draft";
      return `[${tag} ${stamp}] ${message.subject}\n${message.bodyText.slice(0, 400)}`;
    })
    .join("\n\n");

  const money = (cents: number | null) =>
    cents == null ? "?" : `$${(cents / 100).toLocaleString("en-US")}`;

  const userMessage = [
    "## Opportunity",
    `title: ${opportunity.title}${opportunity.company ? ` (${opportunity.company})` : ""}`,
    `stage: ${baseline.stageLabel}`,
    `revenue range: ${money(opportunity.valueLowCents)} to ${money(opportunity.valueHighCents)}`,
    opportunity.priority ? `priority: ${opportunity.priority}` : null,
    opportunity.lastTouch
      ? `last touch: ${opportunity.lastTouch.toISOString().slice(0, 10)}`
      : "last touch: none recorded",
    opportunity.nextAction
      ? `producer's current next action, verbatim from the form: ${opportunity.nextAction}`
      : null,
    opportunity.notes
      ? `producer's relationship and production notes, verbatim and hand-written:\n${opportunity.notes}`
      : null,
    "",
    "## Contact, the person on the other side",
    opportunity.contact
      ? [
          `name: ${opportunity.contact.name}`,
          opportunity.contact.company ? `company: ${opportunity.contact.company}` : null,
          `contact stage: ${opportunity.contact.stage}`,
          opportunity.contact.nextAction
            ? `producer's next action on the contact: ${opportunity.contact.nextAction}`
            : null,
          opportunity.contact.notes
            ? `contact notes, verbatim from the producer, real relationship intel, weight it heavily:\n${opportunity.contact.notes}`
            : null,
        ]
          .filter(Boolean)
          .join("\n")
      : "none linked",
    "",
    "## Deterministic baseline read, pre-computed by rules, a sanity check and not gospel",
    `  momentum:     ${baseline.relationshipMomentum.label} (${baseline.relationshipMomentum.tone}) ${baseline.relationshipMomentum.detail}`,
    `  engagement:   ${baseline.clientEngagement.label} (${baseline.clientEngagement.tone}) ${baseline.clientEngagement.detail}`,
    `  relationship: ${baseline.relationshipStrength.label} (${baseline.relationshipStrength.tone}) ${baseline.relationshipStrength.detail}`,
    `  proposal:     ${baseline.proposalStatus.label} (${baseline.proposalStatus.tone}) ${baseline.proposalStatus.detail}`,
    `  fit:          ${baseline.operationalFit.label} (${baseline.operationalFit.tone}) ${baseline.operationalFit.detail}`,
    `  strategic:    ${baseline.strategicValue.label} (${baseline.strategicValue.tone}) ${baseline.strategicValue.detail}`,
    `  DNA:          ${baseline.projectDna.join(", ")}`,
    `  risk:         ${baseline.riskSignal}`,
    `  rule-based recommended move: ${baseline.recommendedMove}`,
    "",
    recentThread
      ? `Recent thread, most recent last:\n${recentThread}`
      : "Recent thread: empty, no outbound or inbound messages yet.",
    "",
    priorDecisions.length > 0
      ? `Prior strategy decisions on this opportunity:\n${priorDecisions
          .map(
            (decision) =>
              `  ${decision.action} on ${decision.actionAt.slice(0, 10)}: "${decision.summary.headline ?? ""}"`,
          )
          .join("\n")}`
      : "Prior strategy decisions: none yet, this is the first run.",
    params.userPrompt ? `\nProducer note: ${params.userPrompt}` : null,
    "",
    "Call the strategy tool now with { headline, narrative, recommendedMove, openQuestions, tone }.",
  ]
    .filter(Boolean)
    .join("\n");

  const inputPacket = {
    opportunityId: opportunity.id,
    baseline,
    priorDecisionCount: priorDecisions.length,
    recentMessageCount: opportunity.messages.length,
    userPrompt: params.userPrompt ?? null,
  };

  const startedAt = Date.now();
  const result = await withModelGatewayRetry(
    () =>
      generateText({
        model: MODEL,
        system: buildStrategySystemPrompt(companyName),
        messages: [{ role: "user", content: userMessage }],
        tools: {
          strategy: {
            description: "Return the structured strategy read for this opportunity.",
            inputSchema: strategyToolSchema,
          },
        },
        toolChoice: "required",
        temperature: 0.2,
      }),
    { route: "opportunity.strategy" },
  );

  const toolCall = result.toolCalls.find((call) => call.toolName === "strategy");
  if (!toolCall) {
    throw new OpportunityAIError("The model did not return a structured strategy", 502);
  }
  const parsed = strategyToolSchema.safeParse(toolCall.input);
  if (!parsed.success) {
    throw new OpportunityAIError(
      `Strategy output failed validation: ${parsed.error.message}`,
      502,
    );
  }

  const run = await prisma.opportunityAssistantRun.create({
    data: {
      tenantId: opportunity.tenantId,
      opportunityId: opportunity.id,
      decisionMode: "strategy",
      userPrompt: params.userPrompt ?? null,
      inputPacket: inputPacket as unknown as object,
      output: parsed.data as unknown as object,
      tokensIn: result.usage?.inputTokens ?? null,
      tokensOut: result.usage?.outputTokens ?? null,
      latencyMs: Date.now() - startedAt,
      model: MODEL,
    },
  });

  return { runId: run.id, strategy: parsed.data };
}

/** The most recent persisted strategy for one opportunity, or null. */
export async function latestOpportunityStrategy(opportunityId: string): Promise<{
  runId: string;
  strategy: OpportunityStrategy;
  createdAt: Date;
  producerAction: string | null;
} | null> {
  const run = await prisma.opportunityAssistantRun.findFirst({
    where: { opportunityId, decisionMode: "strategy" },
    orderBy: { createdAt: "desc" },
    select: { id: true, output: true, createdAt: true, producerAction: true },
  });
  if (!run) return null;
  const parsed = strategyToolSchema.safeParse(run.output);
  // A run written by the old rules-only route does not match this shape.
  // Reading it as "no strategy yet" is honest; rendering half of it is not.
  if (!parsed.success) return null;
  return {
    runId: run.id,
    strategy: parsed.data,
    createdAt: run.createdAt,
    producerAction: run.producerAction,
  };
}
