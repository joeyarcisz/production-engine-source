/**
 * The most a model call can cost, worked out BEFORE it runs.
 *
 * A workspace spending prepaid credits has every call's worst case taken from
 * its balance first (lib/ai/credits.ts), so this number has to be a true upper
 * bound, not an estimate. Pure: no database, no env.
 *
 * Input: no tokenizer we use packs more than one token into a byte of text, so
 * the UTF-8 byte length of everything sent (prompt, tool definitions, response
 * schema) bounds the input tokens. An image costs fewer tokens than its bytes;
 * a PDF can cost more (a page is billed as text plus a picture of the page), so
 * file bytes count twice. Nothing is billed past the model's context window.
 *
 * Output: the call's own maxOutputTokens, which the metering provider always
 * sets (DEFAULT_MAX_OUTPUT_TOKENS when the call site did not), plus any
 * extended-thinking budget, which Anthropic bills on top of it.
 */
import { callCostMicroCents, type ModelPrice } from "./model-pricing";

/** Applied when a call site sets no output limit. The largest any site asks for. */
export const DEFAULT_MAX_OUTPUT_TOKENS = 32_000;

/** No call is billed past the largest context window any model here offers. */
export const MAX_INPUT_TOKENS = 1_000_000;

/** Framing tokens a provider adds around each message and part. */
const PER_NODE_TOKENS = 8;

/** A file passed by URL has no size we can see before it is fetched. */
const URL_FILE_TOKENS = 200_000;

const encoder = new TextEncoder();

function isFilePart(value: Record<string, unknown>): boolean {
  return value.type === "file" || value.type === "image";
}

function binaryBytes(value: unknown): number | null {
  if (value instanceof Uint8Array) return value.byteLength;
  if (value instanceof ArrayBuffer) return value.byteLength;
  return null;
}

/** A token bound for an arbitrary prompt value. Exported for the tests. */
export function inputTokenBound(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "string") return encoder.encode(value).byteLength;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return PER_NODE_TOKENS;
  }
  const bytes = binaryBytes(value);
  if (bytes !== null) return bytes * 2;
  if (value instanceof URL) return URL_FILE_TOKENS;
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, item) => sum + inputTokenBound(item) + PER_NODE_TOKENS, 0);
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    let total = PER_NODE_TOKENS;
    for (const [key, child] of Object.entries(obj)) {
      total += encoder.encode(key).byteLength;
      if (isFilePart(obj) && (key === "data" || key === "image")) {
        // A file's data as a base64 or data: string is still a file.
        total +=
          typeof child === "string" ? encoder.encode(child).byteLength * 2 : inputTokenBound(child);
      } else {
        total += inputTokenBound(child);
      }
    }
    return total;
  }
  return 0;
}

function thinkingBudget(providerOptions: unknown): number {
  const anthropic = (providerOptions as { anthropic?: { thinking?: { budgetTokens?: unknown } } } | undefined)
    ?.anthropic;
  const budget = anthropic?.thinking?.budgetTokens;
  return typeof budget === "number" && Number.isFinite(budget) && budget > 0 ? Math.ceil(budget) : 0;
}

/** The fields of a language-model call the bound reads. */
export interface BoundedLanguageCall {
  prompt: unknown;
  tools?: unknown;
  responseFormat?: unknown;
  maxOutputTokens?: number;
  providerOptions?: unknown;
}

export function maxLanguageCallCostMicroCents(args: {
  modelId: string;
  call: BoundedLanguageCall;
  overrides?: ReadonlyArray<readonly [string, ModelPrice]>;
}): number {
  const { call } = args;
  const inputTokens = Math.min(
    MAX_INPUT_TOKENS,
    inputTokenBound(call.prompt) + inputTokenBound(call.tools) + inputTokenBound(call.responseFormat),
  );
  const outputTokens =
    (call.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS) + thinkingBudget(call.providerOptions);
  return callCostMicroCents({
    modelId: args.modelId,
    inputTokens,
    outputTokens,
    overrides: args.overrides,
  });
}

export function maxEmbeddingCallCostMicroCents(args: {
  modelId: string;
  values: readonly unknown[];
  overrides?: ReadonlyArray<readonly [string, ModelPrice]>;
}): number {
  return callCostMicroCents({
    modelId: args.modelId,
    inputTokens: Math.min(MAX_INPUT_TOKENS, inputTokenBound(args.values)),
    outputTokens: 0,
    overrides: args.overrides,
  });
}
