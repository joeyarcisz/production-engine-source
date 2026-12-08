/**
 * Claude tool definitions for the AI Production Estimator.
 * Two tools: generate_estimate (structured output) and ask_question (clarifications).
 *
 * The line-item schema lives in lib/line-item.ts (shared with persistence
 * and budget seeding) so generation and storage can never drift.
 *
 * Two estimate shapes share one line-item contract:
 *  - Three-path (Minimum / Right / Premium), the chat estimator surfaces
 *    (public /estimator and the authed AI panel). One messy brief in, three
 *    client-ready paths out; the Right path is the recommended scope.
 *  - Single estimate, the Scope Engine scenario generator and the intake
 *    pipeline, which price ONE estimate against an external target range.
 */
import { tool } from "ai";
import { z } from "zod";
import { generatedLineItemSchema, normalizeShootDays } from "./line-item";

/**
 * Shoot days as the schema accepts them and as the columns can hold them.
 *
 * The description invites a half-day scope because that is a real one, but
 * Estimate.shootDays, BidScenario.shootDays and the scope snapshot are all
 * `Int?`. Rounding here keeps the promise honest instead of handing a
 * fraction to an integer column.
 */
const shootDaysSchema = (description: string) =>
  z.number().describe(description).transform(normalizeShootDays);

export const evalComplexitiesSchema = z
  .object({
    crew: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    equipment: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    location: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    talent: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    post: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    deliverable: z.enum(["none", "low", "medium", "high", "critical", "unknown"]),
    safety: z.enum(["none", "low", "medium", "high", "critical", "unknown"]).optional(),
  })
  .optional()
  .describe("Eval-only normalized complexity levels for scope/estimator golden-case scoring.");

export const ESTIMATE_PATH_KEYS = ["minimum", "right", "premium"] as const;
export type EstimatePathKey = (typeof ESTIMATE_PATH_KEYS)[number];

/** One estimate path: a complete, independently priced scope. */
export const estimatePathSchema = z.object({
  summary: z
    .string()
    .describe("One sentence: what this path buys and its posture (lean / recommended / strongest)."),
  shootDays: shootDaysSchema(
    "Shoot days for THIS path. May be fractional for half-day scopes; it is rounded to a whole day on arrival.",
  ),
  crewShape: z
    .string()
    .describe('Short crew descriptor for this path, e.g. "4-person: DP, gaffer, sound, PA".'),
  // min(1): every path ships fully priced. A payload with an empty path is a
  // contract violation (observed under long-generation pressure: a complete
  // Minimum followed by hollow Right/Premium), and rejecting it here routes
  // the call into the repair hook instead of persisting a hollow estimate.
  lineItems: z.array(generatedLineItemSchema).min(1),
  notIncluded: z
    .array(z.string())
    .describe(
      "What this path deliberately excludes or trims relative to a fuller scope. Minimum lists real cuts; Premium may be empty.",
    ),
  whyTheseNumbers: z
    .string()
    .describe("Two or three sentences: where the money goes on this path and what it protects."),
  confidence: z.enum(["high", "medium", "low"]),
});

export type EstimatePath = z.infer<typeof estimatePathSchema>;

/**
 * The three-path generate_estimate payload, the chat estimator contract.
 * Exported standalone so non-chat callers validate against the EXACT shape
 * the chat tool uses: generation paths never drift.
 */
export const generateEstimateInputSchema = z
  .object({
    title: z.string(),
    projectType: z.string().describe("Matched archetype name"),
    market: z.string(),
    evalComplexities: evalComplexitiesSchema,
    paths: z.object({
      minimum: estimatePathSchema,
      right: estimatePathSchema,
      premium: estimatePathSchema,
    }),
    recommendedPath: z
      .enum(ESTIMATE_PATH_KEYS)
      .describe("Which path you recommend. Right unless a stated budget or risk forces otherwise."),
    recommendationReason: z
      .string()
      .describe("One or two sentences on why the recommended path is the right call for this brief."),
    priceMovers: z
      .array(z.string())
      .describe("The specific facts that would move any path's price up or down, one per entry."),
    warnings: z.array(z.string()),
    assumptions: z.array(z.string()).describe("Cross-path scope assumptions, explicitly labeled."),
    terms: z
      .array(z.string())
      .describe(
        "Client-facing commercial terms that make the estimate sendable paper: validity window, deposit/payment split, included revision rounds and overage basis, cancellation ladder, usage posture, actual-expense billing.",
      ),
  });

export type GenerateEstimateInput = z.infer<typeof generateEstimateInputSchema>;

/**
 * Terminal acknowledgement for a generate tool.
 *
 * The client reads the estimate off the tool INPUT and loads it into the
 * builder, so nothing here needs to compute a result. The execute exists
 * because a tool without one produces no tool_result part, and
 * convertToModelMessages then replays the assistant's tool_use with nothing
 * answering it. The Anthropic API rejects that history, so in guided mode the
 * first follow-up after a generated estimate failed the whole request. This
 * is the same reason askQuestionTool carries one.
 */
const CAPTURED_RESULT =
  "Estimate captured and shown to the producer in the builder. Do not call this tool again unless the producer asks for a new estimate.";

export const generateEstimateTool = tool({
  description:
    "Generate the complete estimate: three fully priced paths (Minimum, Right, Premium), each with its own line items and totals, plus a recommendation. Call this once when you have enough information.",
  inputSchema: generateEstimateInputSchema,
  execute: async () => CAPTURED_RESULT,
});

/**
 * Single-estimate payload, the Scope Engine scenario generator and the
 * Phase 5 intake pipeline price one estimate against an external target
 * range, so they keep the pre-three-path shape.
 */
export const singleEstimateInputSchema = z.object({
  title: z.string(),
  shootDays: shootDaysSchema(
    "Shoot days. May be fractional for half-day scopes; it is rounded to a whole day on arrival.",
  ),
  projectType: z.string().describe("Matched archetype name"),
  market: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
  evalComplexities: evalComplexitiesSchema,
  lineItems: z.array(generatedLineItemSchema),
  warnings: z.array(z.string()),
  assumptions: z.array(z.string()),
});

export type SingleEstimateInput = z.infer<typeof singleEstimateInputSchema>;

export const generateSingleEstimateTool = tool({
  description:
    "Generate a complete production estimate with line items, totals, and analysis. Call this when you have enough information to build the estimate.",
  inputSchema: singleEstimateInputSchema,
  execute: async () => CAPTURED_RESULT,
});

export const askQuestionInputSchema = z.object({
  text: z.string().describe("The question"),
  options: z
    .array(z.string())
    .optional()
    .describe("Optional multiple choice answers"),
  context: z.string().describe("Why this information matters"),
  impact: z.string().describe("How the answer affects the budget"),
});

export type AskQuestionInput = z.infer<typeof askQuestionInputSchema>;

export const askQuestionTool = tool({
  description:
    "Ask the user a clarifying question to improve the estimate. Use when critical information is missing. Prefer multiple choice options.",
  inputSchema: askQuestionInputSchema,
  // Execute returns a static result so the conversation history has a valid
  // tool_result between the assistant's tool_use and the next user turn.
  // Without this, the Anthropic API rejects multi-turn guided conversations.
  execute: async ({ text }) =>
    `Question displayed to user: "${text}". The user's answer will appear in the next message. Do NOT repeat this question. When you receive the answer, call generate_estimate immediately.`,
});
