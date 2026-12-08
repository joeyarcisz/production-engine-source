/**
 * The AI spend chokepoint.
 *
 * WHY A PROVIDER AND NOT A ROUTE GUARD
 * There are 23 places in this app that call the AI SDK directly (streamText,
 * generateText, generateObject, embed), spread across routes, libs, tool-repair
 * callbacks, and retry loops. Every one of them passes a bare model-id string
 * ("anthropic/claude-sonnet-4.6"), which the SDK resolves through its default
 * provider. Guarding routes one by one would leave holes the day someone adds
 * the 24th call site, and self-serve signup means those holes bill a stranger's
 * usage to the owner's card.
 *
 * So the meter goes where every call already converges: the default provider.
 * `globalThis.AI_SDK_DEFAULT_PROVIDER` is read by the SDK at call time, so
 * installing a wrapped gateway here covers every present and future call site
 * with no edit to any of them. instrumentation.ts installs it once per server
 * process, before any request is handled.
 *
 * Route handlers should ALSO call assertAiSpendAllowed() so a refused request
 * gets a clean 402 instead of a mid-stream error. That is UX; this is the
 * enforcement.
 *
 * PREPAID CREDITS: every call's worst case (lib/ai/call-bound.ts) is taken
 * from the workspace's balance before the model runs and settled to the real
 * cost when it finishes. A call that throws gets its reservation back. A
 * stream that never reports usage (aborted, errored mid-flight) keeps the
 * whole reservation: its tokens are unknown, and the worst case is the only
 * number known to be paid for. transformParams gives every call an output
 * limit, which is what makes the worst case finite.
 */
import { gateway } from "@ai-sdk/gateway";
import type {
  EmbeddingModelV3Middleware,
  LanguageModelV3Middleware,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
  ProviderV3,
} from "@ai-sdk/provider";
import { wrapEmbeddingModel, wrapLanguageModel } from "ai";
import { getTenant, withTenant, type TenantContext } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import {
  assertAiSpendAllowed,
  recordAiSpend,
  releaseAiReservation,
  reserveAiSpend,
  type RecordedUsage,
} from "./spend-guard";
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  maxEmbeddingCallCostMicroCents,
  maxLanguageCallCostMicroCents,
} from "./call-bound";
import { parsePriceOverrides } from "./model-pricing";
import type { SpendBucket } from "./spend-policy";

/** Sum the usage shape into plain input/output token counts. */
export function tokensFromUsage(usage: LanguageModelV3Usage | undefined): {
  inputTokens: number;
  outputTokens: number;
} | null {
  const input = usage?.inputTokens;
  const output = usage?.outputTokens;
  // `total` is the provider's own number when it supplies one. When it does
  // not, rebuild it from the parts rather than billing the call as free.
  const inputParts = [input?.noCache, input?.cacheRead, input?.cacheWrite];
  const outputParts = [output?.text, output?.reasoning];
  const inputTokens =
    input?.total ?? (inputParts.some((n) => n !== undefined) ? sum(inputParts) : undefined);
  const outputTokens =
    output?.total ?? (outputParts.some((n) => n !== undefined) ? sum(outputParts) : undefined);
  // No usage at all is not a free call: it is a call we cannot price. The
  // caller bills its worst case instead (unknownUsage below).
  if (!isTokenCount(inputTokens) || !isTokenCount(outputTokens)) return null;
  return { inputTokens, outputTokens };
}

function sum(parts: Array<number | undefined>): number {
  return parts.reduce<number>((total, n) => total + (n ?? 0), 0);
}

function isTokenCount(n: number | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

/**
 * A call that ran but reported no usable token counts. It is billed at the
 * worst case that was reserved for it, so a provider that drops usage can only
 * ever overcharge, never hand out AI for nothing.
 */
function unknownUsage(
  kind: RecordedUsage["kind"],
  modelId: string,
  boundMicroCents: number,
  reservedMicroCents: number,
): RecordedUsage {
  logError(
    { route: "lib/ai/provider (USAGE MISSING, BILLED AT WORST CASE)" },
    new Error(`${modelId} returned no usable token counts.`),
  );
  return {
    kind,
    modelId,
    inputTokens: 0,
    outputTokens: 0,
    costMicroCents: Math.max(Math.ceil(boundMicroCents), reservedMicroCents),
  };
}

/**
 * A stream is consumed AFTER the route handler returns, which is outside the
 * request's AsyncLocalStorage scope. Capture the scope while we still have it
 * and re-enter it when the finish part arrives, or the ledger write would run
 * tenant-less and either fail closed or land in the wrong place.
 */
function captureScope(): TenantContext | null {
  const ctx = getTenant();
  return ctx ? { ...ctx } : null;
}

async function recordInScope(
  scope: TenantContext | null,
  bucket: SpendBucket,
  usage: RecordedUsage,
  reservedMicroCents: number,
): Promise<void> {
  if (!scope) {
    await recordAiSpend(bucket, usage, reservedMicroCents);
    return;
  }
  await withTenant(scope, () => recordAiSpend(bucket, usage, reservedMicroCents));
}

function priceOverrides() {
  return parsePriceOverrides(process.env.PE_AI_PRICE_OVERRIDES);
}

export const spendMeteringMiddleware: LanguageModelV3Middleware = {
  specificationVersion: "v3",

  async transformParams({ params }) {
    // System-credential routes and fallbacks must exclude training providers.
    // BYOK uses the provider agreement; this flag does not enforce BYOK policy.
    return {
      ...params,
      // An output limit on every call, so its worst-case cost is finite.
      maxOutputTokens: params.maxOutputTokens === undefined ? DEFAULT_MAX_OUTPUT_TOKENS : params.maxOutputTokens,
      providerOptions: {
        ...params.providerOptions,
        gateway: {
          ...params.providerOptions?.gateway,
          disallowPromptTraining: true,
        },
      },
    };
  },

  async wrapGenerate({ doGenerate, model, params }) {
    const gate = await assertAiSpendAllowed();
    const bound = maxLanguageCallCostMicroCents({
      modelId: model.modelId,
      call: params,
      overrides: priceOverrides(),
    });
    const reserved = await reserveAiSpend(gate, bound);
    let result: Awaited<ReturnType<typeof doGenerate>>;
    try {
      result = await doGenerate();
    } catch (error) {
      await releaseAiReservation(gate, reserved);
      throw error;
    }
    const tokens = tokensFromUsage(result.usage);
    await recordAiSpend(
      gate.bucket,
      tokens
        ? { kind: "language", modelId: model.modelId, ...tokens }
        : unknownUsage("language", model.modelId, bound, reserved),
      reserved,
    );
    return result;
  },

  async wrapStream({ doStream, model, params }) {
    const gate = await assertAiSpendAllowed();
    const bound = maxLanguageCallCostMicroCents({
      modelId: model.modelId,
      call: params,
      overrides: priceOverrides(),
    });
    const reserved = await reserveAiSpend(gate, bound);
    const scope = captureScope();
    let opened: Awaited<ReturnType<typeof doStream>>;
    try {
      opened = await doStream();
    } catch (error) {
      await releaseAiReservation(gate, reserved);
      throw error;
    }
    const { stream, ...rest } = opened;

    let usage: LanguageModelV3Usage | undefined;
    const meter = new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
      transform(part, controller) {
        if (part.type === "finish") usage = part.usage;
        controller.enqueue(part);
      },
      async flush() {
        // A stream that errors mid-flight never emits a finish part, and one
        // that finishes without counts cannot be priced. Both are billed at
        // the worst case reserved for them, which also counts them against a
        // comp budget instead of leaving them off the books.
        const tokens = tokensFromUsage(usage);
        await recordInScope(
          scope,
          gate.bucket,
          tokens
            ? { kind: "language", modelId: model.modelId, ...tokens }
            : unknownUsage("language", model.modelId, bound, reserved),
          reserved,
        );
      },
    });

    return { stream: stream.pipeThrough(meter), ...rest };
  },
};

export const embeddingMeteringMiddleware: EmbeddingModelV3Middleware = {
  specificationVersion: "v3",

  async wrapEmbed({ doEmbed, model, params }) {
    const gate = await assertAiSpendAllowed();
    const bound = maxEmbeddingCallCostMicroCents({
      modelId: model.modelId,
      values: params.values,
      overrides: priceOverrides(),
    });
    const reserved = await reserveAiSpend(gate, bound);
    let result: Awaited<ReturnType<typeof doEmbed>>;
    try {
      result = await doEmbed();
    } catch (error) {
      await releaseAiReservation(gate, reserved);
      throw error;
    }
    const tokens = result.usage?.tokens;
    await recordAiSpend(
      gate.bucket,
      isTokenCount(tokens)
        ? { kind: "embedding", modelId: model.modelId, inputTokens: tokens, outputTokens: 0 }
        : unknownUsage("embedding", model.modelId, bound, reserved),
      reserved,
    );
    return result;
  },
};

/**
 * A model kind the meter does not cover. Nothing calls one today; refusing it
 * means the first caller adds metering instead of spending unmetered.
 */
function unmetered(kind: string): () => never {
  return () => {
    throw new Error(
      `${kind} models are not metered by lib/ai/provider.ts, so they are refused. ` +
        "Add metering before calling one.",
    );
  };
}

/**
 * The gateway with the meter attached. Language and embedding models are
 * wrapped; every other model kind is refused, because a call the meter cannot
 * see is a call nothing is known to pay for.
 */
export function buildMeteredProvider(base: ProviderV3 = gateway): ProviderV3 {
  return {
    specificationVersion: "v3",
    languageModel: (modelId) =>
      wrapLanguageModel({
        model: base.languageModel(modelId),
        middleware: spendMeteringMiddleware,
      }),
    embeddingModel: (modelId) =>
      wrapEmbeddingModel({
        model: base.embeddingModel(modelId),
        middleware: embeddingMeteringMiddleware,
      }),
    textEmbeddingModel: (modelId) =>
      wrapEmbeddingModel({
        model: base.embeddingModel(modelId),
        middleware: embeddingMeteringMiddleware,
      }),
    imageModel: unmetered("Image"),
    transcriptionModel: unmetered("Transcription"),
    speechModel: unmetered("Speech"),
    rerankingModel: unmetered("Reranking"),
  };
}

let installed = false;

/**
 * Install the metered provider as the SDK default. Idempotent: Next.js can
 * call register() more than once per process during dev HMR, and double
 * wrapping would double count every call.
 */
export function installMeteredAiProvider(): void {
  if (installed) return;
  globalThis.AI_SDK_DEFAULT_PROVIDER = buildMeteredProvider();
  installed = true;
}

/** Test seam: forget the install so a suite can re-install a fake. */
export function resetMeteredAiProviderForTests(): void {
  installed = false;
  globalThis.AI_SDK_DEFAULT_PROVIDER = undefined;
}
