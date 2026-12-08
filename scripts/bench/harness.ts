/**
 * Generation harness: ARM A (in-process PE estimator pipeline, identical to the
 * public /api/estimates/ai route minus HTTP/auth) and ARM B (naked baseline
 * prompt = the "just prompt an LLM" condition). Plus retry/backoff, token
 * accounting, and estimated cost.
 */
import { generateText } from "ai";
import { ESTIMATOR_SYSTEM_PROMPT } from "@/lib/estimator-prompt";
import { getEstimatorContext } from "@/lib/estimator-kb";
import { createEstimatorToolRepair } from "@/lib/estimator-tool-repair";
import { generateEstimateTool, type GenerateEstimateInput } from "@/lib/estimator-tools";
import {
  estimatorParallelEnabled,
  generateThreePathEstimate,
} from "@/lib/estimator-generate";
import type { BudgetGuardReport } from "@/lib/estimator-budget-guard";
import { EstimateIntegrityError } from "@/lib/estimate-integrity";
import { buildNakedPrompt, ARM_A_MODEL, type BenchBrief } from "./fixtures";

/**
 * Gateway list pricing ($/M tokens) for budget tracking ONLY. Copied from
 * https://ai-gateway.vercel.sh/v1/models on 2026-09-23; re-check it there
 * before trusting a cost figure. The old table booked Opus at $15/$75, three
 * times the gateway's $5/$25, and every run's cost read 3x high.
 * haiku-4-5 and gemini-3-pro-preview are not listed under those ids, so
 * they keep their previous figures.
 */
export const PRICING: Record<string, { in: number; out: number }> = {
  "anthropic/claude-opus-4.7": { in: 5, out: 25 },
  "anthropic/claude-opus-4.8": { in: 5, out: 25 },
  "anthropic/claude-haiku-4-5": { in: 1, out: 5 },
  "openai/gpt-5.6-sol": { in: 4, out: 20 },
  "openai/gpt-5.5-pro": { in: 30, out: 180 },
  "openai/gpt-5": { in: 1.25, out: 10 },
  "google/gemini-3.1-pro-preview": { in: 2, out: 12 },
  "google/gemini-3-pro-preview": { in: 1.25, out: 10 },
  "google/gemini-2.5-pro": { in: 1.25, out: 10 },
};

export type Usage = { inputTokens: number; outputTokens: number; totalTokens: number };

export function estCost(model: string, usage: Usage): number {
  const p = PRICING[model] ?? { in: 5, out: 20 };
  return (usage.inputTokens / 1e6) * p.in + (usage.outputTokens / 1e6) * p.out;
}

function normUsage(u: unknown): Usage {
  const x = (u ?? {}) as Record<string, number>;
  const inputTokens = Number(x.inputTokens ?? x.promptTokens ?? 0) || 0;
  const outputTokens = Number(x.outputTokens ?? x.completionTokens ?? 0) || 0;
  const totalTokens = Number(x.totalTokens ?? inputTokens + outputTokens) || inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}

async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const wait = 1500 * Math.pow(2, i);
      console.warn(`  [retry] ${label} attempt ${i + 1}/${attempts} failed: ${err instanceof Error ? err.message : String(err)}; waiting ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

const QUICK_MODE_INSTRUCTION =
  "\n\nMODE: Quick. Generate immediately, do not ask questions. You MUST call the generate_estimate tool with all three paths.";

export type ArmAResult = {
  ok: boolean;
  estimate: GenerateEstimateInput | null;
  toolCallProduced: boolean;
  ragChars: number;
  usage: Usage;
  costUsd: number;
  latencyMs: number;
  guard: BudgetGuardReport | null;
  error?: string;
  finishReason?: string;
};

/**
 * ARM A: faithful in-process replica of app/api/estimates/ai/route.ts. Uses
 * generateText (the non-streaming twin of the route's streamText) so we can
 * read the resolved tool call; every other knob matches the route exactly.
 */
export async function generateArmA(brief: BenchBrief): Promise<ArmAResult> {
  const t0 = Date.now();
  const userQuery = brief.brief;

  let ragContext = "";
  try {
    ragContext = await withRetry(`ARM A RAG ${brief.id}`, () => getEstimatorContext(userQuery));
  } catch (err) {
    console.warn(`  [warn] ARM A RAG failed for ${brief.id}, continuing without: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    let estimate: GenerateEstimateInput | null;
    let usage: Usage;
    let finishReason: string;
    let guard: BudgetGuardReport | null = null;

    if (estimatorParallelEnabled()) {
      // Parallel three-path core: identical to what the chat routes ship.
      const result = await generateThreePathEstimate({
        basePrompt: ESTIMATOR_SYSTEM_PROMPT,
        ragContext,
        messages: [{ role: "user", content: userQuery }],
        mode: "quick",
        model: ARM_A_MODEL,
        routeLabel: `bench ARM A ${brief.id}`,
        // app/api/estimates/ai/route.ts passes "self_serve". Omitting it ran
        // the bench under the producer default, which blocks on unsourced
        // lines and self-repaired guardrails that the public route labels and
        // discloses, so the bench refused estimates a visitor would receive.
        reviewSurface: "self_serve",
      });
      estimate = result.kind === "estimate" ? result.estimate : null;
      guard = result.kind === "estimate" ? result.guard ?? null : null;
      usage = normUsage(result.usage);
      finishReason = estimate != null ? "tool-calls" : "other";
    } else {
      // Legacy single-call path (ESTIMATOR_PARALLEL_PATHS=off): the pre-split
      // baseline, kept for before/after A/B under identical conditions.
      const systemPrompt =
        ESTIMATOR_SYSTEM_PROMPT +
        QUICK_MODE_INSTRUCTION +
        (ragContext ? `\n\nRATE REFERENCE CONTEXT:\n${ragContext}` : "");
      const result = await withRetry(`ARM A gen ${brief.id}`, () =>
        generateText({
          model: ARM_A_MODEL,
          system: systemPrompt,
          prompt: userQuery,
          tools: { generate_estimate: generateEstimateTool },
          experimental_repairToolCall: createEstimatorToolRepair({ route: "bench ARM A", model: ARM_A_MODEL }),
          toolChoice: "required",
          temperature: 0.3,
          maxOutputTokens: 32_000,
        }),
      );
      const toolCall = result.toolCalls?.find((c) => c.toolName === "generate_estimate");
      estimate = (toolCall?.input as GenerateEstimateInput | undefined) ?? null;
      usage = normUsage(result.usage);
      finishReason = result.finishReason;
    }

    return {
      ok: estimate != null,
      estimate,
      toolCallProduced: estimate != null,
      ragChars: ragContext.length,
      usage,
      costUsd: estCost(ARM_A_MODEL, usage),
      latencyMs: Date.now() - t0,
      guard,
      finishReason,
      error: estimate == null ? "no generate_estimate tool call produced" : undefined,
    };
  } catch (err) {
    // A refused estimate still spent every model call up to finalization.
    // Book that spend, or the scoreboard reports refusals as free.
    const spent =
      err instanceof EstimateIntegrityError && err.usage
        ? err.usage
        : { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    return {
      ok: false,
      estimate: null,
      toolCallProduced: false,
      ragChars: ragContext.length,
      usage: spent,
      costUsd: estCost(ARM_A_MODEL, spent),
      latencyMs: Date.now() - t0,
      guard: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type ArmBResult = {
  ok: boolean;
  text: string;
  usage: Usage;
  costUsd: number;
  latencyMs: number;
  error?: string;
};

/**
 * ARM B: naked prompt to a baseline model. No system scaffold, no RAG, no
 * tools. This is exactly the "paste the brief into a chat model" condition.
 */
export async function generateArmB(brief: BenchBrief, model: string): Promise<ArmBResult> {
  const t0 = Date.now();
  try {
    const result = await withRetry(`ARM B ${model} ${brief.id}`, () =>
      generateText({
        model,
        prompt: buildNakedPrompt(brief.brief),
        temperature: 0.3,
        maxOutputTokens: 32_000,
      }),
    );
    const usage = normUsage(result.usage);
    return {
      ok: result.text.trim().length > 0,
      text: result.text,
      usage,
      costUsd: estCost(model, usage),
      latencyMs: Date.now() - t0,
      error: result.text.trim().length === 0 ? "empty text" : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      text: "",
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      costUsd: 0,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
