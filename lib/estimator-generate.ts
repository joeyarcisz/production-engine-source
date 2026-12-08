/**
 * Parallel three-path estimate generator - the shared generation core behind
 * all three estimator chat routes (public, admin panel, and authenticated
 * tenant) and the benchmark harness (scripts/bench). It stays tenant-agnostic:
 * the caller passes its own base prompt and does any tenant work in onEstimate,
 * so this module never reaches tenant scope (marketing-isolation invariant).
 *
 * WHY THIS EXISTS: the monolithic generate_estimate call built all three
 * fully-priced paths (Minimum / Right / Premium) in ONE streamed tool call.
 * Instrumentation on 2026-07-15 showed ~94% of the 2.5-7 min latency was serial
 * output-token generation (12k-22k tokens per estimate on Opus at ~90 tok/s);
 * RAG (~4s) and time-to-first-token (~3s) were rounding error. Splitting the
 * three paths into concurrent generations cuts the serial output wall to a
 * single path's worth (~1/3), so wall-clock drops with it.
 *
 * The three paths are behavioral SIBLINGS: each concurrent call gets the SAME
 * base system prompt + RAG context and differs only by a path-posture
 * instruction, so rate grounding and the scope-calibration contract are
 * identical to the monolithic call. The Right (recommended) call additionally
 * emits the shared estimate metadata; the assembled object is validated against
 * the exact generateEstimateInputSchema the routes have always shipped, so the
 * frontend, persistence, and money recompute are unchanged.
 *
 * Model tiering: ESTIMATOR_PATH_MODEL overrides the model for the
 * Minimum/Premium builders (defaults to the primary model).
 */
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  tool,
} from "ai";
import type { LanguageModelUsage, ModelMessage, ToolSet, UIMessageStreamWriter } from "ai";
import { z } from "zod";

import {
  askQuestionInputSchema,
  askQuestionTool,
  estimatePathSchema,
  evalComplexitiesSchema,
  generateEstimateInputSchema,
  generateEstimateTool,
  ESTIMATE_PATH_KEYS,
  type AskQuestionInput,
  type EstimatePath,
  type GenerateEstimateInput,
} from "./estimator-tools";
import { createEstimatorToolRepair, createToolRepair } from "./estimator-tool-repair";
import {
  enforceEstimateBudgetGuard,
  type BudgetGuardReport,
} from "./estimator-budget-guard";
import { logError, logWarn } from "./logger";
import {
  EstimateIntegrityError,
  finalizeEstimateIntegrity,
  type FinalizedThreePathEstimate,
  type EstimateReviewSurface,
  type UnsourcedLinePolicy,
} from "./estimate-integrity";
import {
  ESTIMATOR_PROGRESS_PART,
  estimatorProgressPartId,
  pathPreviewFromPath,
  type EstimatorProgressEvent,
  type EstimatorProgressListener,
} from "./estimator-progress";
import {
  POSITION_ONLY,
  priceChecksForEstimate,
  type EstimatePriceChecks,
  type PriceCheckViewer,
} from "./estimate-price-check";

/* ------------------------------------------------------------------ */
/* Config knobs                                                         */
/* ------------------------------------------------------------------ */

/** Compatibility for benchmark callers; paid-beta generation is always shared. */
export function estimatorParallelEnabled(): true {
  return true;
}

/** Model for the Minimum/Premium path builders; defaults to the primary model. */
function pathBuilderModel(primaryModel: string): string {
  const override = process.env.ESTIMATOR_PATH_MODEL?.trim();
  return override && override.length > 0 ? override : primaryModel;
}

/* ------------------------------------------------------------------ */
/* Sub-call schemas + tools                                             */
/* ------------------------------------------------------------------ */

/**
 * The Right (recommended) path plus every shared, estimate-level field. One
 * concurrent call owns this so the merged estimate has a single source of truth
 * for title/market/recommendation/terms - the other two calls emit only their
 * path. Field descriptions mirror generateEstimateInputSchema exactly.
 */
export const rightPathWithMetaSchema = z.object({
  title: z.string(),
  projectType: z.string().describe("Matched archetype name"),
  market: z.string(),
  evalComplexities: evalComplexitiesSchema,
  path: estimatePathSchema.describe("The RIGHT (recommended) path - fully priced."),
  clientBudget: z
    .object({
      amount: z
        .number()
        .describe(
          "The binding number in whole dollars: the ceiling if firm, the stated target, or the TOP of a stated range.",
        ),
      kind: z
        .enum(["hard_ceiling", "soft_target"])
        .describe(
          "hard_ceiling only when the brief marks the number firm, a cap, a max, do-not-exceed, or cannot-go-over. Everything else, including ranges and 'around $X', is soft_target.",
        ),
      quote: z
        .string()
        .describe(
          "The client's own budget words verbatim from the brief, for example 'Our budget is $9,000 and it's firm'.",
        ),
    })
    .nullable()
    .describe(
      "The project budget the client explicitly stated in the brief. null when the brief names no budget number. Never infer a budget the client did not state.",
    ),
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

export type RightPathWithMeta = z.infer<typeof rightPathWithMetaSchema>;

const buildRightPathTool = tool({
  description:
    "Emit the recommended RIGHT path (fully priced) plus the shared estimate fields (title, market, recommendation, price movers, warnings, assumptions, terms). Call this once.",
  inputSchema: rightPathWithMetaSchema,
});

const buildPathTool = tool({
  description:
    "Emit ONE fully priced estimate path (its line items, summary, crew shape, exclusions, and analysis). Call this once.",
  inputSchema: estimatePathSchema,
});

/* ------------------------------------------------------------------ */
/* Instructions                                                         */
/* ------------------------------------------------------------------ */

export const QUICK_MODE_INSTRUCTION =
  "\n\nMODE: Quick. Generate immediately, do not ask questions. You MUST call the generate_estimate tool with all three paths.";

export const GUIDED_MODE_INSTRUCTION =
  "\n\nMODE: Guided. Always produce the estimate; never answer with only a question. When critical information is missing, pick a stated working answer, let the three paths span the plausible answers so the client sees a range, and list the details that would narrow it in assumptions. You MUST call generate_estimate (all three paths). Never respond with plain text only.";

const PARALLEL_BUILD_HEADER = `

## PARALLEL PATH BUILD (OVERRIDES THE OUTPUT FORMAT ABOVE)
This request builds ONE path of the three-path estimate. The other paths are being built at the same time by separate calls and merged into the final estimate. Everything above about rates, scope calibration, the Minimum/Right/Premium ladder, budget anchoring, sanity checks, hidden-cost triggers, and client-facing copy STILL governs how you size and write this path. The ONLY change is the output shape: you emit exactly ONE path via the named tool, never a three-path generate_estimate call.
Use the same market, usage posture, and core deliverables the brief states so this path stays consistent with its siblings. Keep line notes to one short clause or null and honor the payload-brevity rule.`;

const RIGHT_INSTRUCTION = `

YOUR TASK: build the RIGHT (recommended) path AND fill the shared estimate fields.
- The RIGHT path is the recommended execution: the smallest estimate that fully and defensibly covers the described work, with the best balance of quality, risk control, crew, schedule, and client outcome. If the brief states a budget, target, benchmark, or "is $X realistic?", the Right total must land within 10% of that anchor (trim scope, not just rates, to fit); a firm ceiling ("firm", "cap", "do not exceed") binds Right at or under it.
- Fill clientBudget exactly per its schema description. Use null when the brief states no budget number, and never infer one.
- Sum your own path's line items before emitting; your total is machine-verified. If the brief states a firm ceiling, your line items MUST sum at or under it.
- ALSO fill the shared, estimate-level fields: title, projectType (matched archetype), market, recommendedPath ("right" unless a hard ceiling forces "minimum" or a genuine risk profile demands "premium"), recommendationReason, priceMovers (3-6 brief-specific facts), warnings, assumptions (cross-path), and terms.
- A leaner Minimum path and a richer Premium path are being built in parallel. Do not state sibling-path dollar totals; write recommendationReason around the client's stated number and your own path's true relationship to it. Downstream verification corrects any total that does not match the line-item sum.
Call build_right_path now.`;

const MINIMUM_INSTRUCTION = `

YOUR TASK: build the MINIMUM path only.
- Lean but professional: the smallest estimate that fully covers the core deliverable - disciplined, not broken. Protect non-negotiable safety, compliance, producer, and approval work. It must sit BELOW the recommended Right scope in price, and land meaningfully below any stated budget anchor. Name every real cut in this path's notIncluded. A stated tight budget (artist budget, founder-scale brief, firm low ceiling) is a real signal to take an owner-operator / role-compressed shape - name the compression in crewShape.
- Sum your line items before emitting. When the brief states a budget number, land your total meaningfully below it, targeting roughly 75 to 90 percent of it.
Call build_path now.`;

const PREMIUM_INSTRUCTION = `

YOUR TASK: build the PREMIUM path only.
- The strongest, safest execution of the SAME job (not a bigger, different job): more prep, better coverage, senior crew, smoother post, more finishing and contingency the client can see. It sits ABOVE the recommended Right scope, inside the scale band's upper range. If the brief states a firm ceiling, Premium ALSO respects it and spends the headroom on risk control instead of exceeding it - put any above-ceiling execution in notIncluded as labeled options. Premium's notIncluded may be empty.
- Sum your line items before emitting; a firm ceiling binds YOUR total too.
Call build_path now.`;

/* ------------------------------------------------------------------ */
/* Usage accounting                                                     */
/* ------------------------------------------------------------------ */

export type EstimatorUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

function normUsage(usage: LanguageModelUsage | undefined): EstimatorUsage {
  const inputTokens = Number(usage?.inputTokens ?? 0) || 0;
  const outputTokens = Number(usage?.outputTokens ?? 0) || 0;
  const totalTokens = Number(usage?.totalTokens ?? inputTokens + outputTokens) || inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}

/**
 * Run the integrity finalizer, and if it refuses the estimate, attach the
 * tokens already spent to the error so the refusal is not metered as free.
 */
export function withRefusalUsage<T>(usage: EstimatorUsage, finalize: () => T): T {
  try {
    return finalize();
  } catch (error) {
    if (error instanceof EstimateIntegrityError) error.usage = usage;
    throw error;
  }
}

function sumUsage(usages: EstimatorUsage[]): EstimatorUsage {
  return usages.reduce(
    (acc, u) => ({
      inputTokens: acc.inputTokens + u.inputTokens,
      outputTokens: acc.outputTokens + u.outputTokens,
      totalTokens: acc.totalTokens + u.totalTokens,
    }),
    { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  );
}

/* ------------------------------------------------------------------ */
/* Sub-call runners                                                     */
/* ------------------------------------------------------------------ */

async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        logWarn({ route: label, stage: "estimator-generate:retry", attempt: i + 1 }, String(err));
        await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

type PathBuildKey = "minimum" | "premium";

/** Build one Minimum/Premium path via a forced single-tool call + repair. */
async function buildAltPath(
  pathKey: PathBuildKey,
  args: {
    basePrompt: string;
    ragBlock: string;
    messages: ModelMessage[];
    model: string;
    routeLabel: string;
  },
): Promise<{ path: EstimatePath; usage: EstimatorUsage }> {
  const instruction = pathKey === "minimum" ? MINIMUM_INSTRUCTION : PREMIUM_INSTRUCTION;
  const system = args.basePrompt + args.ragBlock + PARALLEL_BUILD_HEADER + instruction;
  const label = `${args.routeLabel} (${pathKey})`;

  // Validate the returned payload INSIDE the retry: deterministic + model
  // repair can still leave a malformed tool call (observed: the model emits a
  // string where the path object goes under generation pressure), and a fresh
  // generation almost always clears it. Without this, a malformed payload flows
  // to assembly and fails the whole estimate.
  return await withRetry(
    label,
    async () => {
      const result = await generateText({
        model: args.model,
        system,
        messages: args.messages,
        tools: { build_path: buildPathTool },
        experimental_repairToolCall: createToolRepair({
          route: label,
          model: args.model,
          schema: estimatePathSchema,
          toolName: "build_path",
        }),
        toolChoice: "required",
        temperature: 0.3,
        maxOutputTokens: 32_000,
      });

      const call = result.toolCalls?.find((c) => c.toolName === "build_path");
      if (!call) throw new Error(`${label}: no build_path tool call produced`);
      const parsed = estimatePathSchema.safeParse(call.input);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${label}: build_path payload invalid (${issue?.path.join(".")}: ${issue?.message})`);
      }
      return { path: parsed.data, usage: normUsage(result.usage) };
    },
    3,
  );
}

type RightOrAsk =
  | { kind: "right"; right: RightPathWithMeta; usage: EstimatorUsage }
  | { kind: "question"; question: AskQuestionInput; usage: EstimatorUsage };

/**
 * Build the Right path + shared metadata. In guided mode this call ALSO holds
 * the ask_question tool, so it is the single point that decides ask-vs-generate
 * (keeping the guided ask contract intact without a separate router hop).
 */
async function buildRightOrAsk(args: {
  basePrompt: string;
  ragBlock: string;
  messages: ModelMessage[];
  model: string;
  mode: "quick" | "guided";
  routeLabel: string;
}): Promise<RightOrAsk> {
  const system = args.basePrompt + args.ragBlock + PARALLEL_BUILD_HEADER + RIGHT_INSTRUCTION;
  const label = `${args.routeLabel} (right)`;
  const tools: ToolSet =
    // Every request gets an estimate, so no mode offers the model a
    // question in place of one. Open price drivers are priced as a range
    // (see openQuestionInstruction) and asked after the estimate.
    { build_right_path: buildRightPathTool };

  // Validate the returned payload INSIDE the retry (see buildAltPath): a
  // malformed build_right_path payload that survives repair is re-generated
  // rather than flowed into assembly.
  return await withRetry(
    label,
    async () => {
      const result = await generateText({
        model: args.model,
        system,
        messages: args.messages,
        tools,
        experimental_repairToolCall: createToolRepair({
          route: label,
          model: args.model,
          schema: rightPathWithMetaSchema,
          toolName: "build_right_path",
        }),
        toolChoice: "required",
        temperature: 0.3,
        maxOutputTokens: 32_000,
      });

      const ask = result.toolCalls?.find((c) => c.toolName === "ask_question");
      if (ask) {
        const parsed = askQuestionInputSchema.safeParse(ask.input);
        if (!parsed.success) throw new Error(`${label}: ask_question payload invalid`);
        return { kind: "question", question: parsed.data, usage: normUsage(result.usage) };
      }
      const right = result.toolCalls?.find((c) => c.toolName === "build_right_path");
      if (!right) throw new Error(`${label}: no build_right_path tool call produced`);
      const parsed = rightPathWithMetaSchema.safeParse(right.input);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${label}: build_right_path payload invalid (${issue?.path.join(".")}: ${issue?.message})`);
      }
      return { kind: "right", right: parsed.data, usage: normUsage(result.usage) };
    },
    3,
  );
}

/* ------------------------------------------------------------------ */
/* Assembly + orchestration                                             */
/* ------------------------------------------------------------------ */

function assembleEstimate(
  right: RightPathWithMeta,
  minimum: EstimatePath,
  premium: EstimatePath,
): GenerateEstimateInput {
  const estimate = {
    title: right.title,
    projectType: right.projectType,
    market: right.market,
    ...(right.evalComplexities ? { evalComplexities: right.evalComplexities } : {}),
    paths: { minimum, right: right.path, premium },
    recommendedPath: right.recommendedPath,
    recommendationReason: right.recommendationReason,
    priceMovers: right.priceMovers,
    warnings: right.warnings,
    assumptions: right.assumptions,
    terms: right.terms,
  };
  // Validate the merged object against the exact contract the routes ship, so a
  // malformed merge fails loudly here instead of reaching the frontend.
  return generateEstimateInputSchema.parse(estimate);
}

export type EstimatorGenerationResult =
  | {
      kind: "estimate";
      estimate: FinalizedThreePathEstimate;
      usage: EstimatorUsage;
      guard?: BudgetGuardReport;
    }
  | { kind: "question"; question: AskQuestionInput; usage: EstimatorUsage };

export type ThreePathGenerationParams = {
  /** ESTIMATOR_SYSTEM_PROMPT (public/admin) or the tenant system prompt. */
  basePrompt: string;
  /** Raw RAG context block (may be empty). */
  ragContext: string;
  /** Already converted to model messages by the caller. */
  messages: ModelMessage[];
  mode: "quick" | "guided";
  /** Primary (Right) model, e.g. anthropic/claude-opus-4.7. */
  model: string;
  routeLabel: string;
  /**
   * Who is on the other end. Omitted means "producer", the conservative
   * default where every gate blocks. The public marketing estimator passes
   * "self_serve". See EstimateReviewSurface in lib/estimate-integrity.ts for
   * exactly what that relaxes and what it does not.
   */
  reviewSurface?: EstimateReviewSurface;
  /** See UnsourcedLinePolicy in lib/estimate-integrity.ts. */
  unsourcedLines?: UnsourcedLinePolicy;
  /** Live stage/path progress as generation runs; see lib/estimator-progress.ts. */
  onProgress?: EstimatorProgressListener;
};

export function estimatorAuthoritativeSourceText(
  messages: ModelMessage[],
): string {
  return messages
    .filter((message) => message.role === "user")
    .flatMap((message) => {
      if (typeof message.content === "string") return [message.content];
      return message.content.flatMap((part) =>
        typeof part === "object" &&
        part !== null &&
        "type" in part &&
        part.type === "text" &&
        "text" in part &&
        typeof part.text === "string"
          ? [part.text]
          : [],
      );
    })
    .map((text) => text.trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Generate a three-path estimate with the paths built concurrently. Quick mode
 * fires all three at once; guided mode runs the Right/ask call first (so it can
 * ask a question) and only then fans out Minimum + Premium.
 */
export async function generateThreePathEstimate(
  params: ThreePathGenerationParams,
): Promise<EstimatorGenerationResult> {
  // Progress is best-effort UI signal only; a broken listener must never take
  // generation down with it.
  const report = (event: EstimatorProgressEvent): void => {
    try {
      params.onProgress?.(event);
    } catch {
      // ignore
    }
  };
  const authoritativeSourceText = estimatorAuthoritativeSourceText(
    params.messages,
  );
  const ragBlock = params.ragContext ? `\n\nRATE REFERENCE CONTEXT:\n${params.ragContext}` : "";
  const altModel = pathBuilderModel(params.model);
  const rightArgs = {
    basePrompt: params.basePrompt,
    ragBlock,
    messages: params.messages,
    model: params.model,
    routeLabel: params.routeLabel,
  };
  const altArgs = {
    basePrompt: params.basePrompt,
    ragBlock,
    messages: params.messages,
    model: altModel,
    routeLabel: params.routeLabel,
  };

  report({ kind: "stage", stage: "reading" });

  // Reports "started" the moment the sub-call's promise exists, and "done"
  // the moment it resolves, independent of the sibling calls it runs beside.
  const trackAltPath = (
    path: PathBuildKey,
    args: typeof altArgs,
  ): Promise<{ path: EstimatePath; usage: EstimatorUsage }> => {
    report({ kind: "path", path, status: "started" });
    return buildAltPath(path, args).then((built) => {
      report({ kind: "path", path, status: "done", preview: pathPreviewFromPath(built.path) });
      return built;
    });
  };

  if (params.mode === "guided") {
    report({ kind: "stage", stage: "building" });
    report({ kind: "path", path: "right", status: "started" });
    const right = await buildRightOrAsk({ ...rightArgs, mode: "guided" });
    if (right.kind === "question") {
      report({ kind: "question" });
      return { kind: "question", question: right.question, usage: right.usage };
    }
    report({
      kind: "path",
      path: "right",
      status: "done",
      preview: pathPreviewFromPath(right.right.path),
    });
    const [minimum, premium] = await Promise.all([
      trackAltPath("minimum", altArgs),
      trackAltPath("premium", altArgs),
    ]);
    report({ kind: "stage", stage: "guarding" });
    const guarded = await enforceEstimateBudgetGuard({
      estimate: assembleEstimate(right.right, minimum.path, premium.path),
      clientBudget: right.right.clientBudget ?? null,
      briefText: authoritativeSourceText,
      model: params.model,
      routeLabel: params.routeLabel,
    });
    report({ kind: "stage", stage: "finalizing" });
    const usage = sumUsage([
      right.usage,
      minimum.usage,
      premium.usage,
      guarded.guard.usage,
    ]);
    const estimate = withRefusalUsage(usage, () =>
      finalizeEstimateIntegrity({
        estimate: guarded.estimate,
        authoritativeSourceText,
        routeLabel: params.routeLabel,
        budgetGuard: guarded.guard,
        reviewSurface: params.reviewSurface,
        unsourcedLines: params.unsourcedLines,
      }),
    );
    return { kind: "estimate", estimate, guard: guarded.guard, usage };
  }

  // Quick: all three concurrent.
  report({ kind: "stage", stage: "building" });
  report({ kind: "path", path: "right", status: "started" });
  const rightPromise = buildRightOrAsk({ ...rightArgs, mode: "quick" }).then((r) => {
    if (r.kind === "right") {
      report({
        kind: "path",
        path: "right",
        status: "done",
        preview: pathPreviewFromPath(r.right.path),
      });
    }
    return r;
  });
  const [right, minimum, premium] = await Promise.all([
    rightPromise,
    trackAltPath("minimum", altArgs),
    trackAltPath("premium", altArgs),
  ]);
  if (right.kind !== "right") {
    // Unreachable in quick mode (no ask_question tool), but keep the type honest.
    report({ kind: "question" });
    return { kind: "question", question: right.question, usage: right.usage };
  }
  report({ kind: "stage", stage: "guarding" });
  const guarded = await enforceEstimateBudgetGuard({
    estimate: assembleEstimate(right.right, minimum.path, premium.path),
    clientBudget: right.right.clientBudget ?? null,
    briefText: authoritativeSourceText,
    model: params.model,
    routeLabel: params.routeLabel,
  });
  report({ kind: "stage", stage: "finalizing" });
  const usage = sumUsage([
    right.usage,
    minimum.usage,
    premium.usage,
    guarded.guard.usage,
  ]);
  const estimate = withRefusalUsage(usage, () =>
    finalizeEstimateIntegrity({
      estimate: guarded.estimate,
      authoritativeSourceText,
      routeLabel: params.routeLabel,
      budgetGuard: guarded.guard,
      reviewSurface: params.reviewSurface,
      unsourcedLines: params.unsourcedLines,
    }),
  );
  return { kind: "estimate", estimate, guard: guarded.guard, usage };
}

/* ------------------------------------------------------------------ */
/* Stream emission (route response)                                     */
/* ------------------------------------------------------------------ */

// Mirrors askQuestionTool.execute so the guided ask flow keeps a valid
// tool_result in the conversation history for the follow-up turn.
/**
 * The brief leaves a price driver open. The estimate still ships: the model
 * prices the open answer as a range across the paths and names its working
 * assumption, and the question follows the estimate to narrow it.
 */
export function openQuestionInstruction(question: AskQuestionInput): string {
  return `\n\nOPEN QUESTION: the brief does not answer "${question.text}" (${question.impact}). Do not ask it and do not stall. Price the estimate anyway: pick a stated working answer for the Right path, let Minimum and Premium span the plausible answers so the client sees a real range, and record the working answer in assumptions. The client will be asked this question after the estimate, and their answer narrows the range next turn.`;
}

function askQuestionOutput(text: string): string {
  return `Question displayed to user: "${text}". The user's answer will appear in the next message. Do NOT repeat this question. When you receive the answer, call generate_estimate immediately.`;
}

/**
 * What the browser receives for a generated estimate. The integrity report is
 * the server's own review record and nothing on a page reads it; its
 * calibration line states the total as a multiple of the historical median,
 * which gives the median back. The price check goes out in its place, shaped
 * for this viewer.
 */
export function browserEstimatePayload(
  estimate: FinalizedThreePathEstimate,
  viewer: PriceCheckViewer,
  routeLabel = "estimator",
): Omit<FinalizedThreePathEstimate, "integrity"> & {
  priceChecks: EstimatePriceChecks;
} {
  const { integrity: _integrity, ...visible } = estimate;
  let priceChecks: EstimatePriceChecks = { minimum: null, right: null, premium: null };
  try {
    priceChecks = priceChecksForEstimate(estimate, viewer);
  } catch (error) {
    // The check is a side note. An estimate it cannot read still ships,
    // without the note, rather than costing the producer the whole estimate.
    logError({ route: routeLabel, stage: "estimator-price-check" }, error);
  }
  return { ...visible, priceChecks };
}

/**
 * Write the assembled result into a UI message stream as a single synthetic
 * tool call - generate_estimate for an estimate, ask_question for a question -
 * exactly the shape the frontend already decodes from the monolithic
 * streamText path (part.type "tool-generate_estimate"/"tool-ask_question",
 * state "input-available").
 */
function writeEstimatorResult(
  writer: UIMessageStreamWriter,
  result: EstimatorGenerationResult,
  viewer: PriceCheckViewer = POSITION_ONLY,
  routeLabel?: string,
): void {
  const toolCallId = crypto.randomUUID();
  if (result.kind === "estimate") {
    writer.write({ type: "tool-input-start", toolCallId, toolName: "generate_estimate" });
    writer.write({
      type: "tool-input-available",
      toolCallId,
      toolName: "generate_estimate",
      input: browserEstimatePayload(result.estimate, viewer, routeLabel),
    });
    return;
  }
  writer.write({ type: "tool-input-start", toolCallId, toolName: "ask_question" });
  writer.write({
    type: "tool-input-available",
    toolCallId,
    toolName: "ask_question",
    input: result.question,
  });
  writer.write({
    type: "tool-output-available",
    toolCallId,
    output: askQuestionOutput(result.question.text),
  });
}

function writeEstimatorProgress(
  writer: UIMessageStreamWriter,
  event: EstimatorProgressEvent,
): void {
  writer.write({
    type: ESTIMATOR_PROGRESS_PART,
    id: estimatorProgressPartId(event),
    data: event,
  });
}

/** Emit an already-assembled result as a stream Response (bench harnesses). */
export function estimatorResultStreamResponse(
  result: EstimatorGenerationResult,
  opts: {
    routeLabel: string;
    streamErrorMessage: (error: unknown) => string;
  },
): Response {
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writeEstimatorResult(writer, result, POSITION_ONLY, opts.routeLabel);
    },
    onError: (error) => {
      logError({ route: opts.routeLabel, stage: "estimator-stream" }, error);
      return opts.streamErrorMessage(error);
    },
  });
  return createUIMessageStreamResponse({ stream });
}

/**
 * Route-facing entry: open the UI message stream FIRST, then generate the
 * three-path estimate inside it, writing a progress part for every stage and
 * every finished path, run the per-route side effect (persist/analytics) via
 * onEstimate, and finally write the synthetic tool call the panels decode.
 *
 * Generation runs inside the stream's execute callback. createUIMessageStream
 * invokes execute synchronously, so the work starts within the caller's
 * AsyncLocalStorage tenant scope (lib/tenant-context.ts) and every await
 * inside it keeps that scope, exactly as the scope-engine generate route
 * relies on for streamText.
 *
 * Errors thrown by generation or the side effect reach the panel as an
 * in-stream error part whose text comes from streamErrorMessage, the same
 * mapper that names credit exhaustion, the spend ceiling and an integrity
 * refusal; the panels already match those messages. onError still fires
 * once per failure for route-level analytics.
 */
export type EstimatorSideEffectPolicy = "required" | "best_effort";

export async function runEstimatorSideEffect(params: {
  policy: EstimatorSideEffectPolicy;
  routeLabel: string;
  effect: () => void | Promise<void>;
}): Promise<void> {
  if (params.policy === "required") {
    await params.effect();
    return;
  }

  try {
    await params.effect();
  } catch (error) {
    logError({ route: params.routeLabel, stage: "estimator-onEstimate" }, error);
  }
}

export async function respondWithEstimatorGeneration(params: {
  basePrompt: string;
  ragContext: string;
  messages: ModelMessage[];
  mode: "quick" | "guided";
  model: string;
  routeLabel: string;
  sideEffectPolicy: EstimatorSideEffectPolicy;
  reviewEstimate?: (estimate: FinalizedThreePathEstimate, sourceText: string) => Promise<void>;
  /**
   * Runs before any model spend, on the first turn only. The client always
   * gets an estimate: a question means the brief leaves a price driver open,
   * so the estimate is priced as a range across the plausible answers and the
   * question follows it, to narrow the range on the next turn. Later turns
   * carry the answer, so the gate never asks twice.
   */
  gateBrief?: (sourceText: string) => Promise<AskQuestionInput | null>;
  reviewSurface?: EstimateReviewSurface;
  unsourcedLines?: UnsourcedLinePolicy;
  streamErrorMessage: (error: unknown) => string;
  onEstimate?: (estimate: FinalizedThreePathEstimate, usage: EstimatorUsage) => void | Promise<void>;
  onError?: (error: unknown) => void;
  /**
   * Who is looking, for the price check. The historical dollars go only to a
   * platform owner; left out, the check shows position only.
   */
  priceCheckViewer?: PriceCheckViewer;
  /** Test seam: replaces the real generator. */
  generate?: typeof generateThreePathEstimate;
}): Promise<Response> {
  if (params.sideEffectPolicy === "required" && !params.onEstimate) {
    // A configuration fault, not a generation failure: refuse before any
    // stream opens so the route's own catch answers it.
    const error = new Error(
      `${params.routeLabel}: required estimator side effect is not configured`,
    );
    params.onError?.(error);
    throw error;
  }

  const generate = params.generate ?? generateThreePathEstimate;
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      try {
        const firstTurn =
          params.messages.filter((message) => message.role === "user").length === 1;
        const gateQuestion =
          firstTurn && params.gateBrief
            ? await params.gateBrief(estimatorAuthoritativeSourceText(params.messages))
            : null;
        const result = await generate({
          basePrompt: gateQuestion
            ? params.basePrompt + openQuestionInstruction(gateQuestion)
            : params.basePrompt,
          ragContext: params.ragContext,
          messages: params.messages,
          mode: params.mode,
          model: params.model,
          routeLabel: params.routeLabel,
          reviewSurface: params.reviewSurface,
      unsourcedLines: params.unsourcedLines,
          onProgress: (event) => writeEstimatorProgress(writer, event),
        });

        if (result.kind === "estimate" && params.reviewEstimate) {
          await params.reviewEstimate(result.estimate, estimatorAuthoritativeSourceText(params.messages));
        }

        if (result.kind === "estimate" && params.onEstimate) {
          writeEstimatorProgress(writer, { kind: "stage", stage: "saving" });
          await runEstimatorSideEffect({
            policy: params.sideEffectPolicy,
            routeLabel: params.routeLabel,
            effect: () => params.onEstimate!(result.estimate, result.usage),
          });
        }

        writeEstimatorProgress(writer, { kind: "stage", stage: "done" });
        writeEstimatorResult(writer, result, params.priceCheckViewer, params.routeLabel);
        if (gateQuestion && result.kind === "estimate") {
          writeEstimatorResult(writer, { kind: "question", question: gateQuestion, usage: result.usage });
        }
      } catch (error) {
        params.onError?.(error);
        throw error;
      }
    },
    onError: (error) => {
      logError({ route: params.routeLabel, stage: "estimator-stream" }, error);
      return params.streamErrorMessage(error);
    },
  });
  return createUIMessageStreamResponse({ stream });
}

// Compatibility exports for non-route generation harnesses.
export { createEstimatorToolRepair, generateEstimateTool, askQuestionTool, askQuestionInputSchema };
