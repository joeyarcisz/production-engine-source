/**
 * Claude tool definitions for the Scope Engine.
 * Two tools: generate_scope_packet (structured output) and ask_scope_question (clarifications).
 */
import { tool } from "ai";
import { z } from "zod";
import {
  DELIVERABLE_PLATFORMS,
  RISK_SEVERITIES,
  SCENARIO_LABELS,
} from "./scope-engine-types";
import { scopeIntelligenceV2ProductionInputSchema } from "./scope-intelligence-production";
import {
  tolerantEnum,
  tolerantInt,
  tolerantPositionalLabel,
} from "./ai-tool-input-coercion";

const COMPLEXITY_LEVELS = [
  "none",
  "low",
  "medium",
  "high",
  "critical",
  "unknown",
] as const;

const classicScopePacketInputSchema = z.object({
    title: z.string().describe("Short project title, 3-8 words"),
    summary: z
      .string()
      .describe(
        "One-paragraph scope summary in producer voice (no em dashes)"
      ),
    market: z.string().describe("Market: Chicago, Los Angeles, New York City, etc."),
    projectType: z
      .string()
      .describe(
        "Archetype: 'Broadcast commercial', 'Social campaign', 'Brand film', 'Internal comms', etc."
      ),
    shootDays: z.number().describe("Planned shoot days. May be fractional for half-day scopes."),
    confidence: tolerantEnum(["high", "medium", "low"], "medium"),
    evalComplexities: z
      .object({
        crew: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        equipment: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        location: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        talent: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        post: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        deliverable: tolerantEnum(COMPLEXITY_LEVELS, "unknown"),
        safety: tolerantEnum(COMPLEXITY_LEVELS, "unknown").optional(),
      })
      .optional()
      .describe("Eval-only normalized complexity levels for scope/estimator golden-case scoring."),
    assumptions: z
      .array(z.object({ text: z.string() }))
      .describe(
        "Assumptions driving the scope. Be explicit: 'Non-union talent', 'Client supplies wardrobe', etc."
      ),
    exclusions: z
      .array(z.object({ text: z.string() }))
      .describe(
        "What is explicitly NOT included. 'Music licensing', 'Color grade', etc."
      ),
    risks: z
      .array(
        z.object({
          text: z.string(),
          severity: tolerantEnum([...RISK_SEVERITIES], "medium"),
          mitigation: z.string().optional(),
        })
      )
      .describe(
        "Risks the producer needs to watch: weather, talent avail, permits, budget pressure"
      ),
    deliverableMatrix: z.object({
      rows: z.array(
        z.object({
          platform: tolerantEnum([...DELIVERABLE_PLATFORMS], "other"),
          aspect: z.string(),
          runtime: z.string(),
          language: z.string(),
          versions: tolerantInt({ min: 1 }),
          legalCopy: z.string().nullable(),
        })
      ),
    }),
    bidScenarios: z
      .array(
        z.object({
          label: tolerantPositionalLabel([...SCENARIO_LABELS]),
          title: z.string(),
          description: z.string().optional(),
          estimateStub: z.object({
            shootDays: tolerantInt({ min: 0 }),
            projectType: z.string(),
          }),
        })
      )
      // Every downstream step prices a scenario. A packet with none saved
      // cleanly and then failed every estimate with "did not create a bid
      // scenario", leaving nothing on the page to regenerate from.
      .min(1)
      .describe(
        "2-3 comparable bid scenarios. Label A = lean/fast; B = recommended base; C = elevated/more production value. These scenarios drive downstream estimate totals, so descriptions must include budget/rate posture and a realistic target dollar range when supported by the brief budget or rate evidence."
      ),
});

export const generateFastScopePacketTool = tool({
  description:
    "Generate a fast first-pass scope packet from a brief: structured scope summary, assumptions, exclusions, risks, deliverable matrix, and 2-3 bid scenarios (A/B/C). Use this for intake-to-estimate flows that need a usable packet without the deeper Scope Intelligence V2 layer.",
  inputSchema: classicScopePacketInputSchema,
  execute: async () =>
    "Scope packet captured. The producer can see it rendered below the chat. Do not call this tool again unless the producer asks you to regenerate.",
});

export const generateScopePacketTool = tool({
  description:
    "Generate a complete scope packet from a brief: structured scope summary, assumptions, exclusions, risks, deliverable matrix, and 2-3 bid scenarios (A/B/C). Call this when you have enough information. Do not ask follow-up questions beyond one ask_scope_question if anything critical is missing.",
  inputSchema: classicScopePacketInputSchema.extend({
    scopeIntelligence: scopeIntelligenceV2ProductionInputSchema
      .optional()
      .describe(
        "Optional Scope Packet V2 intelligence layer. Include when there is enough signal. Must use reviewState generated or needs_review, keep reasoning compact, and keep classic packet fields complete."
      ),
  }),
  // The server persists the packet via the /generate/commit route when the
  // tool call arrives. This no-op execute exists so the AI SDK appends a
  // matching tool_result to the transcript, without it, any subsequent
  // message would carry an orphan tool_use and Anthropic returns
  // "Tool result is missing for tool call" (what Joey hit on 2026-04-23).
  execute: async () =>
    "Scope packet captured. The producer can see it rendered below the chat. Do not call this tool again unless the producer asks you to regenerate.",
});

export const askScopeQuestionTool = tool({
  description:
    "Ask ONE clarifying question if the brief is missing a critical fact. Prefer multiple-choice answers. Use sparingly, only when the answer materially changes the packet.",
  inputSchema: z.object({
    text: z.string(),
    options: z.array(z.string()).optional(),
    context: z.string(),
    impact: z.string(),
  }),
  execute: async ({ text }) =>
    `Question displayed to user: "${text}". The user's answer will be in the next message. Do NOT repeat this question.`,
});
