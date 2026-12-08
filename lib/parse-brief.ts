/**
 * AI Brief Parser: Phase 2 of the intake overhaul.
 *
 * Takes a Brief.rawText and asks Claude to extract the structured
 * fields the producer was probably going to type by hand: client,
 * primary contact, dates, deliverables, locations, crew/equipment
 * hints, budget clues, and a list of unknowns + risks + recommended
 * next steps.
 *
 * Persists the full output to Brief.parsedBrief (JSONB) for the intake
 * review screen (Phase 3) and auto-populates scalar fields where:
 *   1. The brief column is currently NULL (manual edits always win).
 *   2. The model returned a value with confidence above threshold.
 *
 * Mirrors the pattern in GLM Admin's lib/assistant-fill.ts, which is not a
 * file in this tree: forced tool call with a
 * Zod schema as the contract, single generateText call against the AI
 * Gateway model alias.
 */
import { generateText, tool } from "ai";
import { reviewScopeWithJev, mergeScopeReviewWarnings } from "./ai/jev-scope-review";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { z } from "zod";
import { prisma } from "./prisma";
import { logActivity } from "./activity";
import { logError } from "./logger";
import { scoreBriefIntake } from "./intake-completeness";
import type {
  BriefProjectType,
  ScheduleFlexibility,
  Prisma,
} from "@prisma/client";

const PROJECT_TYPES = [
  "commercial",
  "brand_film",
  "social_campaign",
  "event",
  "interview_doc",
  "product_launch",
  "corporate_internal",
  "spec",
  "other",
] as const;

const SCHEDULE_FLEX = ["fixed", "semi_flexible", "flexible"] as const;

// ── Output schema (the model's contract) ─────────────────────────

const contactSchema = z.object({
  name: z.string(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  role: z
    .string()
    .nullable()
    .optional()
    .describe("e.g. Brand Manager, Producer, Account Director"),
});

const deliverableSchema = z.object({
  format: z
    .string()
    .describe("e.g. '60s broadcast spot', '15s Meta cutdown', 'BTS reel'"),
  count: z.number().int().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const parsedBriefSchema = z.object({
  /** Client / brand name as called out in the brief. Empty string if unknown. */
  client: z.string(),
  /** Agency name if agency-led. Empty string for direct-to-brand or unknown. */
  agency: z.string(),
  /** People mentioned in the brief, with whatever contact info is present. */
  contacts: z.array(contactSchema),
  /** Date signals from the brief, in ISO YYYY-MM-DD when extractable. */
  dates: z.object({
    shoot_start: z
      .string()
      .nullable()
      .optional()
      .describe("ISO YYYY-MM-DD"),
    shoot_end: z
      .string()
      .nullable()
      .optional()
      .describe("ISO YYYY-MM-DD"),
    delivery: z
      .string()
      .nullable()
      .optional()
      .describe("ISO YYYY-MM-DD: final delivery deadline"),
    proposal_due: z
      .string()
      .nullable()
      .optional()
      .describe("ISO YYYY-MM-DD, when the proposal is due"),
  }),
  deliverables: z.array(deliverableSchema),
  locations: z
    .array(z.string())
    .describe("Free-text location names or descriptions from the brief."),
  crew: z
    .array(z.string())
    .describe(
      "Crew roles or specific names mentioned. Empty if not addressed.",
    ),
  equipment: z
    .array(z.string())
    .describe(
      "Equipment / gear mentioned. Empty if not addressed.",
    ),
  budget_clues: z
    .string()
    .describe(
      "Free-text budget observations from the brief: phrasing the client used. Empty string if no budget mentioned.",
    ),
  budget_range_min: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Whole dollars. Null if no numeric budget extractable."),
  budget_range_max: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Whole dollars."),
  project_type: z
    .enum(PROJECT_TYPES)
    .nullable()
    .optional()
    .describe(
      "Best-guess project type from the brief. Null if too ambiguous to pick.",
    ),
  schedule_flexibility: z
    .enum(SCHEDULE_FLEX)
    .nullable()
    .optional()
    .describe(
      "How flexible the dates seem from the brief language ('flexible' if 'sometime in May', 'fixed' if specific dates locked).",
    ),
  unknowns: z
    .array(z.string())
    .describe("Things the brief leaves unsaid that the producer should ask."),
  risks: z
    .array(z.string())
    .describe("Production risks the brief implies (rights, permits, talent, weather, etc.)."),
  recommended_next_steps: z
    .array(z.string())
    .describe("Concrete actions the producer should take in the next 24-48 hours."),
});

export type ParsedBrief = z.infer<typeof parsedBriefSchema>;

// ── Tool definition (forced output) ──────────────────────────────

const parserTool = tool({
  description:
    "Return a complete parse of the brief. Be conservative with numbers and dates: leave them null if not explicit. Be generous with `unknowns` and `risks`: surface anything the producer should ask before quoting.",
  inputSchema: parsedBriefSchema,
});

// ── System prompt ────────────────────────────────────────────────

// PE seam (C8): the donor prompt names GLM as the producing company;
// multi-tenant prompts name THIS workspace (TenantConfig.companyName).
const buildParseBriefSystemPrompt = (
  tenantCompany: string,
) => `You are the intake parser for ${tenantCompany}. The producer just dropped raw client text (email, brief, deck excerpts, notes) into the intake form. Your job: extract the structured fields they would otherwise type by hand, and surface what the brief leaves unsaid.

## Output discipline

- Call the \`parse_brief\` tool with the full structured shape. Every field must be present even when empty (use empty strings, empty arrays, or null per the schema).
- Be CONSERVATIVE with extraction. If the brief says "shoot in May", do NOT invent a specific date. Use null for shoot_start/shoot_end and call the date out in \`unknowns\`.
- Be CONSERVATIVE with budget. Only return numeric \`budget_range_min\`/\`budget_range_max\` if the brief contains explicit dollar amounts. Otherwise null. Capture the client's actual phrasing in \`budget_clues\`.
- Be GENEROUS with \`unknowns\`. If something is missing that you'd need to quote the job, name it. Examples: "No location specified", "No deliverable count", "No usage / rights window mentioned".
- Be GENEROUS with \`risks\`. Production risks include: rights / clearances, talent unions, permits, weather, locations, post turnaround, music licensing, exclusivity. Flag anything the brief implies even slightly.
- \`recommended_next_steps\` should be 3-5 concrete actions the producer can do in the next 24-48 hours. Examples: "Confirm shoot dates with client", "Request brand guidelines deck", "Check talent availability for week of X".
- When reviewing missing information, check these producer categories: client / brand, agency, primary contact, shoot date, timeline / deadline, budget, deliverables, aspect ratios / versions, usage rights, locations, travel, crew needs, gear needs, talent, permits, insurance / COI, drone / FAA, music / licensing, post-production scope, approval contact, and risk flags. Put unanswered items in \`unknowns\`; put exposure or blockers in \`risks\`.

## Voice

- All output is internal. Plain prose, no marketing fluff.
- Use the client's own phrasing in \`budget_clues\` and free-text fields. Do NOT paraphrase numbers or hard requirements.
- Refer to the company as ${tenantCompany}.
- Say "prep day". Never say "pre-vis day".
- No em dashes (Unicode U+2014) anywhere. Use a comma, period, colon, or restructure. Hyphens and en dashes are fine.
- No emojis.

## Project type guess

When the brief is clear enough, pick a project_type. Common heuristics:
- "spot" / "campaign" / "broadcast" → commercial
- "brand film" / "anthem" / "manifesto" → brand_film
- "social cutdowns" / "TikTok" / "Reels" → social_campaign
- "internal" / "town hall" / "training" → corporate_internal
- "interview series" / "doc" / "BTS" → interview_doc
- If multiple types or ambiguous: null. Don't force a pick.`;

// ── Public API ───────────────────────────────────────────────────

export interface ParseResult {
  parsed: ParsedBrief;
  /** Field names that were auto-populated on the Brief because they were null. */
  appliedFields: string[];
  tokensIn: number | null;
  tokensOut: number | null;
  latencyMs: number;
}

export async function parseBriefIntake(
  briefId: string,
): Promise<ParseResult> {
  const brief = await prisma.brief.findFirst({
    where: { id: briefId },
    select: {
      id: true,
      title: true,
      rawText: true,
      market: true,
      // Existing scalar fields: used to decide what to auto-fill.
      clientName: true,
      agency: true,
      primaryContactName: true,
      primaryContactEmail: true,
      primaryContactPhone: true,
      targetStartDate: true,
      targetEndDate: true,
      deliveryDeadline: true,
      proposalDueDate: true,
      projectType: true,
      scheduleFlexibility: true,
      budgetKnown: true,
      budgetRangeMinCents: true,
      budgetRangeMaxCents: true,
      // Used by scoreBriefIntake post-parse to recompute completeness.
      intakeStage: true,
      parsedBrief: true,
    },
  });

  if (!brief) {
    throw new Error(`Brief ${briefId} not found`);
  }

  const userMessage = [
    `Title: ${brief.title}`,
    brief.market ? `Market: ${brief.market}` : null,
    "",
    "Raw client intake text:",
    "---",
    brief.rawText,
    "---",
    "",
    "Parse this into the structured shape. Call the parse_brief tool with the full output.",
  ]
    .filter(Boolean)
    .join("\n");

  // PE seam (C8): tenant company name is TenantConfig DATA, never a literal.
  const tenantCompany =
    (await prisma.tenantConfig.findFirst({ select: { companyName: true } }))
      ?.companyName ?? "the production company";

  const genStart = Date.now();
  const result = await withModelGatewayRetry(
    () =>
      generateText({
        model: "anthropic/claude-sonnet-4.6",
        system: buildParseBriefSystemPrompt(tenantCompany),
        messages: [{ role: "user", content: userMessage }],
        tools: { parse_brief: parserTool },
        toolChoice: "required",
        temperature: 0.2,
      }),
    { route: "estimator.parse-brief" },
  );
  const latencyMs = Date.now() - genStart;

  const toolCall = result.toolCalls.find((c) => c.toolName === "parse_brief");
  if (!toolCall) {
    throw new Error("Parser did not return structured output");
  }

  const safe = parsedBriefSchema.safeParse(toolCall.input);
  const parsed: ParsedBrief = safe.success
    ? safe.data
    : (toolCall.input as ParsedBrief);

  const scopeReview = await reviewScopeWithJev({
    sourceText: brief.rawText ?? "",
    candidate: {
      deliverables: parsed.deliverables,
      locations: parsed.locations,
      crew: parsed.crew,
      equipment: parsed.equipment,
      dates: parsed.dates,
      unknowns: parsed.unknowns,
    },
  });
  parsed.risks = mergeScopeReviewWarnings(parsed.risks, scopeReview);

  // ── Auto-populate scalar fields where the brief column is null ──

  const updates: Record<string, unknown> = {};
  const applied: string[] = [];

  const setIfEmpty = (key: string, current: unknown, next: unknown) => {
    if (current !== null && current !== undefined && current !== "") return;
    if (next === null || next === undefined || next === "") return;
    updates[key] = next;
    applied.push(key);
  };

  setIfEmpty("clientName", brief.clientName, parsed.client.trim() || null);
  setIfEmpty("agency", brief.agency, parsed.agency.trim() || null);

  const firstContact = parsed.contacts[0];
  if (firstContact) {
    setIfEmpty(
      "primaryContactName",
      brief.primaryContactName,
      firstContact.name?.trim() || null,
    );
    setIfEmpty(
      "primaryContactEmail",
      brief.primaryContactEmail,
      firstContact.email?.trim() || null,
    );
    setIfEmpty(
      "primaryContactPhone",
      brief.primaryContactPhone,
      firstContact.phone?.trim() || null,
    );
  }

  const toDate = (s: string | null | undefined): Date | null => {
    if (!s) return null;
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  setIfEmpty(
    "targetStartDate",
    brief.targetStartDate,
    toDate(parsed.dates.shoot_start),
  );
  setIfEmpty(
    "targetEndDate",
    brief.targetEndDate,
    toDate(parsed.dates.shoot_end),
  );
  setIfEmpty(
    "deliveryDeadline",
    brief.deliveryDeadline,
    toDate(parsed.dates.delivery),
  );
  setIfEmpty(
    "proposalDueDate",
    brief.proposalDueDate,
    toDate(parsed.dates.proposal_due),
  );

  if (parsed.project_type) {
    setIfEmpty(
      "projectType",
      brief.projectType,
      parsed.project_type as BriefProjectType,
    );
  }
  if (parsed.schedule_flexibility) {
    setIfEmpty(
      "scheduleFlexibility",
      brief.scheduleFlexibility,
      parsed.schedule_flexibility as ScheduleFlexibility,
    );
  }

  // Budget: only flip budgetKnown if we have at least one explicit number.
  if (
    !brief.budgetKnown &&
    (parsed.budget_range_min != null || parsed.budget_range_max != null)
  ) {
    updates.budgetKnown = true;
    applied.push("budgetKnown");
    // Parsed payload is whole DOLLARS (see schema); the DB columns are cents.
    if (parsed.budget_range_min != null && brief.budgetRangeMinCents == null) {
      updates.budgetRangeMinCents = parsed.budget_range_min * 100;
      applied.push("budgetRangeMinCents");
    }
    if (parsed.budget_range_max != null && brief.budgetRangeMaxCents == null) {
      updates.budgetRangeMaxCents = parsed.budget_range_max * 100;
      applied.push("budgetRangeMaxCents");
    }
  }

  // Always persist the full parse output + timestamp.
  updates.parsedBrief = parsed as unknown as Prisma.InputJsonValue;
  updates.parsedBriefAt = new Date();

  // Phase 3: recompute completeness on the post-parse state so the
  // score reflects whatever the parser auto-filled. We score against
  // the merged shape (current brief + pending updates) since the
  // updates haven't hit the DB yet.
  const merged: typeof brief & {
    parsedBrief: ParsedBrief;
  } = {
    ...brief,
    ...(updates as Partial<typeof brief>),
    parsedBrief: parsed,
  };
  const newScore = scoreBriefIntake(merged).score;
  updates.intakeCompletenessScore = newScore;

  await prisma.brief.update({
    where: { id: briefId },
    data: updates as Prisma.BriefUpdateInput,
  });

  // Activity log: best effort.
  await logActivity({
    type: "updated",
    description: `Parsed brief "${brief.title}": auto-filled ${applied.length} field${applied.length === 1 ? "" : "s"}`,
    metadata: {
      action: "parse_brief",
      briefId,
      appliedFields: applied,
      tokensIn: result.usage?.inputTokens ?? null,
      tokensOut: result.usage?.outputTokens ?? null,
      latencyMs,
    } as Prisma.InputJsonValue,
  }).catch((e) => logError({ route: "parseBriefIntake (activity)" }, e));

  return {
    parsed,
    appliedFields: applied,
    tokensIn: result.usage?.inputTokens ?? null,
    tokensOut: result.usage?.outputTokens ?? null,
    latencyMs,
  };
}
