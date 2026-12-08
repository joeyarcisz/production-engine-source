/**
 * Surviving a transient AI gateway failure.
 *
 * A model call fails two different ways and they need opposite responses.
 * A 429, a 502, a dropped socket: the request was fine, the path was not, and
 * trying again shortly works. A 400 or a 401: trying again produces the same
 * answer three times and just triples the wait before the user sees it.
 *
 * This app already knew that. The classifier and backoff below ran in
 * lib/scope-estimate-generation.ts and protected exactly one call site, while
 * the estimator generation path, the reranker, the classifier, brief parsing,
 * document intake and the contract loop in ./model-call.ts had nothing: one
 * rate-limit response from the gateway failed the whole request outright.
 * Nothing was wrong with the code, it just was not shared. It is shared now.
 *
 * Streaming is deliberately not covered. `streamText` returns before the
 * gateway has answered, so there is nothing here to catch: a transient failure
 * on those routes surfaces while the client is consuming the stream and has to
 * be handled there (see lib/ai-stream-error.ts).
 *
 * This lives in lib/, NOT lib/ai/, and the difference is load-bearing. The
 * public marketing estimator is structurally forbidden from importing anything
 * under lib/ai/ (tests/platform/marketing-estimator-isolation.test.ts walks
 * its whole import closure to prove it), because that directory is where the
 * tenant-side machinery lives. The marketing estimator needs this retry as
 * much as the tenant one does, and it carries no tenant coupling of its own,
 * so it sits outside that boundary rather than punching a hole in it. Do not
 * move it into lib/ai/ for tidiness.
 */
import { logWarn } from "@/lib/logger";

/** Every `name`/`message` an error carries, including its cause chain. */
function flattenErrorText(error: unknown): string {
  if (!error || typeof error !== "object") return String(error);
  const parts: string[] = [];
  const current = error as { name?: unknown; message?: unknown; cause?: unknown };
  for (const value of [current.name, current.message]) {
    if (value != null) parts.push(String(value));
  }
  if (current.cause) parts.push(flattenErrorText(current.cause));
  return parts.join(" ");
}

/**
 * The HTTP status the failure actually carries, anywhere in its cause chain.
 *
 * The AI SDK wraps gateway failures, so the status is routinely two `cause`
 * levels below the error the caller catches. Reading the field is what makes
 * this reliable; reading the number out of the message text is not, which is
 * the point of the next function.
 */
function statusFromErrorChain(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const current = error as { status?: unknown; statusCode?: unknown; cause?: unknown };
  for (const value of [current.status, current.statusCode]) {
    const status = typeof value === "string" ? Number(value) : value;
    if (typeof status === "number" && Number.isFinite(status)) return status;
  }
  return statusFromErrorChain(current.cause);
}

/** Failures named in words. These are unambiguous wherever they appear. */
const TRANSIENT_PHRASES =
  /\b(GatewayInternalServerError|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|Too Many Requests|rate[ _-]?limit|overloaded|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up|timeout)\b/i;

/**
 * A status code in the message, but only where it is being used as one.
 *
 * A bare `\b(429|500|502|503|504)\b` over the whole message is wrong, and
 * wrong in the direction that costs the most: model errors quote the prompt
 * back, so "rate $500/day exceeds cap" (a permanent validation failure the
 * caller should see immediately) matched, and got retried three times with
 * backoff before returning the identical answer. The number has to be
 * introduced as a status to count as one.
 */
const TRANSIENT_STATUS_IN_TEXT =
  /(?:\bHTTP\b|\bstatus(?:Code)?\b|\bcode\b|\breturned\b|\berror\b)\s*[:=]?\s*(?:429|500|502|503|504)\b/i;

/** Whether trying the same call again could plausibly succeed. */
export function isTransientModelGatewayError(error: unknown): boolean {
  const status = statusFromErrorChain(error);
  if (status !== null) {
    return status === 429 || (status >= 500 && status < 600);
  }
  const text = flattenErrorText(error);
  return TRANSIENT_PHRASES.test(text) || TRANSIENT_STATUS_IN_TEXT.test(text);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ModelGatewayRetryOptions {
  /** Call-site identifier for the log line, e.g. "estimator.generate". */
  route: string;
  /** Total attempts including the first. Default 3. */
  maxAttempts?: number;
  /** Delay before retry N is `baseMs * N`, so 750ms then 1500ms by default. */
  baseMs?: number;
}

/**
 * Run an awaited model call, retrying only what is worth retrying.
 *
 * The backoff is linear rather than exponential on purpose: these calls
 * already take seconds, a user is waiting on the result, and the failures
 * being ridden out are brief. A permanent error is rethrown from the first
 * attempt, unchanged, so callers keep the error they already handle.
 */
export async function withModelGatewayRetry<T>(
  run: () => Promise<T>,
  options: ModelGatewayRetryOptions,
): Promise<T> {
  const { route, maxAttempts = 3, baseMs = 750 } = options;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isTransientModelGatewayError(error)) {
        throw error;
      }
      logWarn(
        {
          route,
          attempt,
          maxAttempts,
          delayMs: baseMs * attempt,
          error: error instanceof Error ? error.message : String(error),
        },
        "ai-gateway-retry",
      );
      await wait(baseMs * attempt);
    }
  }

  throw lastError;
}
