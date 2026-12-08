/**
 * The model-call contract (C3) in one reusable place.
 *
 * A call routed through runStructuredModelCall gets a NAMED schema,
 * VALIDATION against it, a bounded RETRY/REPAIR loop when the model returns
 * something off-contract, and a DIAGNOSTICS receipt describing what happened.
 * Nothing downstream treats a model result as trustworthy until it has parsed
 * against its named schema.
 *
 * This header used to claim every non-embedding LLM call in the app runtime
 * came through here. It did not, and does not: the estimator generation path,
 * the reranker, the classifier, brief parsing, document intake and the
 * streaming routes all call the SDK directly. The claim is worth correcting
 * rather than deleting, because a false account of coverage is what stops the
 * next reader looking. Structured extraction routes through here; free-text
 * and streaming generation does not.
 *
 * Transport is the repo-native Vercel AI SDK (`generateObject`), no LiteLLM,
 * no Python sidecar for routing (C3). The generator is injectable so the
 * contract loop is unit-testable without a live gateway.
 */
import { generateObject } from "ai";
import type { z } from "zod";
import { isTransientModelGatewayError, withModelGatewayRetry } from "@/lib/model-gateway-retry";

/** A receipt for one contracted model call, logged, and attached to errors. */
export interface ModelCallDiagnostics {
  /** Stable name of the call site + schema, e.g. "intake.extraction-result". */
  name: string;
  model: string;
  /** How many generate attempts ran (1 = first try succeeded). */
  attempts: number;
  /** True when a later attempt succeeded after an earlier one failed. */
  repaired: boolean;
  ok: boolean;
  durationMs: number;
  /** One human-readable line per failed attempt (Zod message or thrown error). */
  validationErrors: string[];
}

/** Thrown when every attempt (incl. repairs) fails validation or generation. */
export class ModelCallError extends Error {
  readonly diagnostics: ModelCallDiagnostics;
  constructor(diagnostics: ModelCallDiagnostics) {
    super(
      `Model call "${diagnostics.name}" failed after ${diagnostics.attempts} attempt(s): ` +
        (diagnostics.validationErrors.at(-1) ?? "no object generated")
    );
    this.name = "ModelCallError";
    this.diagnostics = diagnostics;
  }
}

/**
 * Minimal generator surface the contract loop depends on. The default impl
 * wraps `generateObject`; tests inject a fake to exercise repair/diagnostics
 * deterministically. Return the raw object: the loop validates it.
 */
export type StructuredGenerator = (req: {
  model: string;
  system?: string;
  prompt: string;
  /** Present from attempt 2 on: the prior failure, so the model can repair. */
  repairNote?: string;
}) => Promise<{ object: unknown }>;

function defaultGenerator<T>(schema: z.ZodType<T>): StructuredGenerator {
  return async ({ model, system, prompt, repairNote }) => {
    const fullPrompt = repairNote ? `${prompt}\n\n${repairNote}` : prompt;
    const { object } = await generateObject({
      model,
      schema,
      system,
      prompt: fullPrompt,
      temperature: 0,
    });
    return { object };
  };
}

/**
 * Run a schema-validated model call with a bounded repair loop.
 *
 * Returns the parsed data plus a diagnostics receipt. Throws ModelCallError
 * (carrying the receipt) only after the first attempt AND every repair attempt
 * have failed to produce a schema-valid object, so a caller can degrade to
 * manual review instead of persisting garbage.
 */
export async function runStructuredModelCall<T>(opts: {
  name: string;
  schema: z.ZodType<T>;
  model: string;
  system?: string;
  prompt: string;
  /** Extra repair attempts after the first try. Default 2 (3 total). */
  maxRepairAttempts?: number;
  /** Injectable generator (defaults to a `generateObject` wrapper). */
  generate?: StructuredGenerator;
}): Promise<{ data: T; diagnostics: ModelCallDiagnostics }> {
  const maxRepairAttempts = opts.maxRepairAttempts ?? 2;
  const generate = opts.generate ?? defaultGenerator(opts.schema);
  const validationErrors: string[] = [];
  const startedAt = Date.now();

  for (let attempt = 1; attempt <= maxRepairAttempts + 1; attempt++) {
    const repairNote =
      attempt === 1
        ? undefined
        : `Your previous response was rejected: ${validationErrors.at(-1)}. ` +
          `Return ONLY a value that exactly matches the required schema.`;
    try {
      // A rate limit is not an off-contract response. Riding out the transient
      // failure here keeps it from spending one of the repair attempts and,
      // worse, from becoming the next attempt's repairNote: the model was
      // being told "your previous response was rejected: fetch failed" and
      // asked to correct a response it never got to give.
      const { object } = await withModelGatewayRetry(
        () =>
          generate({
            model: opts.model,
            system: opts.system,
            prompt: opts.prompt,
            repairNote,
          }),
        { route: `model-call.${opts.name}` },
      );
      const parsed = opts.schema.safeParse(object);
      if (parsed.success) {
        return {
          data: parsed.data,
          diagnostics: {
            name: opts.name,
            model: opts.model,
            attempts: attempt,
            repaired: attempt > 1,
            ok: true,
            durationMs: Date.now() - startedAt,
            validationErrors,
          },
        };
      }
      validationErrors.push(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    } catch (error) {
      // Still transient after the retries above means the gateway is down, not
      // that the model misunderstood. Surface the transport error the caller
      // can act on instead of burning the repair budget and reporting a
      // schema failure that never happened.
      if (isTransientModelGatewayError(error)) throw error;
      validationErrors.push(error instanceof Error ? error.message : String(error));
    }
  }

  throw new ModelCallError({
    name: opts.name,
    model: opts.model,
    attempts: maxRepairAttempts + 1,
    repaired: false,
    ok: false,
    durationMs: Date.now() - startedAt,
    validationErrors,
  });
}
