/**
 * Shared classification for AI stream errors surfaced to chat panels.
 *
 * The AI SDK masks real error text by default ("An error occurred"), which
 * makes AI Gateway credit exhaustion look like a code bug: every assistant
 * dies with a generic "hit an error" line and the real cause only exists in
 * the platform logs. Routes pass one of the `*StreamErrorMessage` helpers to
 * `toUIMessageStreamResponse({ onError })` so exhaustion reaches the person
 * looking at the screen; panels use `isCreditsExhaustedMessage` to render it
 * verbatim instead of their generic copy.
 *
 * Two audiences, two messages:
 *
 *   operatorStreamErrorMessage  - surfaces on operator-authenticated routes.
 *     Names the vendor, the balance, and the fix.
 *   tenantStreamErrorMessage    - surfaces on the public marketing estimator
 *     and the tenant-facing estimator. A paying customer or an anonymous
 *     visitor must not be shown Production Engine's billing state, but they
 *     still deserve to know the pause is on our side and not in their brief.
 *
 * Isomorphic on purpose (no server imports): client panels import the
 * matcher, routes import the classifiers.
 */

export const AI_CREDITS_EXHAUSTED_MESSAGE =
  "AI is paused: the AI Gateway credit balance is at zero, so every request is rejected. Top up the balance on the gateway account (or enable auto top-up), then send that again. No code is broken.";

export const AI_CAPACITY_PAUSED_MESSAGE =
  "AI is paused right now because of a service limit on our side, not anything in your brief. Nothing you entered was lost. Try again shortly.";

/**
 * Prefix on every message produced by the AI spend gate
 * (lib/ai/spend-guard.ts). It is what makes the refusal recognisable to chat
 * panels without them importing the guard, and it keeps the sentence honest:
 * the pause is on this workspace's allowance, not on the customer's brief.
 */
export const AI_SPEND_LIMIT_PREFIX =
  "AI generation is paused for this workspace: ";

/**
 * The public estimator's answer to a visitor (app/api/estimates/ai/route.ts).
 * No workspace pays for a call made there, so it runs no model for anyone but
 * the platform operator.
 */
export const PUBLIC_ESTIMATOR_CLOSED_MESSAGE =
  "Live AI estimates run inside a Production Engine workspace on a paid plan. See the plans at production-engine.com/pricing.";

/**
 * Shown when the estimate failed a blocking integrity check.
 *
 * It says the estimator withheld the estimate on purpose, because that is what
 * happened, and it does not blame the visitor's brief. Naming the failing check
 * would leak internal guard names to an anonymous visitor and tell them nothing
 * they can act on; the specific reasons stay in the platform logs.
 */
export const AI_ESTIMATE_REVIEW_MESSAGE =
  "The estimator would not stand behind the numbers on this one, so it held it back. Try again.";

/** The AI Gateway rejects every request, including BYOK, at zero balance. */
export function isCreditBalanceError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : String(error ?? "");
  return message.includes("positive credit balance");
}

/**
 * A refusal from the trial spend ceiling.
 *
 * Matched on the error NAME rather than `instanceof`, deliberately. This
 * module is isomorphic and is imported by the public marketing estimator,
 * whose import closure is asserted to contain nothing from lib/ai/
 * (tests/platform/marketing-estimator-isolation.test.ts). Duck typing keeps
 * that boundary intact and keeps the guard out of the client bundle.
 */
export function isAiSpendLimitError(error: unknown): boolean {
  return error instanceof Error && error.name === "AiSpendLimitError";
}

/**
 * A refusal from the publishable-integrity gate (lib/estimate-integrity.ts).
 *
 * Matched on the error NAME for the same isolation reason as the spend limit
 * above: importing `EstimateIntegrityError` here would drag the whole
 * finalizer closure into the public estimator's client bundle.
 *
 * This is not a crash. The estimate generated, then failed a blocking check,
 * so the gate refused to publish it rather than show a client something it
 * cannot stand behind. It reached the visitor as an HTTP 500 until 2026-08-06,
 * which read as a broken product instead of a deliberate refusal.
 */
export function isEstimateIntegrityError(error: unknown): boolean {
  return error instanceof Error && error.name === "EstimateIntegrityError";
}

function spendLimitMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : "";
  return `${AI_SPEND_LIMIT_PREFIX}${detail}`.trim();
}

/**
 * For toUIMessageStreamResponse({ onError }) on operator-authenticated routes.
 */
export function operatorStreamErrorMessage(error: unknown): string {
  if (isCreditBalanceError(error)) return AI_CREDITS_EXHAUSTED_MESSAGE;
  if (isAiSpendLimitError(error)) return spendLimitMessage(error);
  if (isEstimateIntegrityError(error)) return AI_ESTIMATE_REVIEW_MESSAGE;
  // Keep everything else masked; panels fall back to their generic copy.
  return "error";
}

/**
 * For toUIMessageStreamResponse({ onError }) on client-facing routes. Same
 * classification, no internal billing detail in the text.
 */
export function tenantStreamErrorMessage(error: unknown): string {
  if (isCreditBalanceError(error)) return AI_CAPACITY_PAUSED_MESSAGE;
  if (isAiSpendLimitError(error)) return spendLimitMessage(error);
  if (isEstimateIntegrityError(error)) return AI_ESTIMATE_REVIEW_MESSAGE;
  return "error";
}

/**
 * The three-path estimator now opens its stream first and generates inside it,
 * so a generation failure reaches the panel as an in-stream error part whose
 * text comes from the streamErrorMessage mappers above. This helper still
 * covers what throws BEFORE a stream opens (the trial spend ceiling a route
 * checks up front, RAG failures, the intake pipeline): it lands in the route's
 * catch, where it used to become a generic 500. Return plain text with an
 * accurate status instead: the AI SDK transport uses the response body
 * verbatim as `error.message`, so the panel can render the real cause.
 *
 * Handles the three classes that are not server faults: gateway credit
 * exhaustion (503), the trial spend ceiling (402), and a blocking integrity
 * refusal (422). Returns null for every other error, which stays a 500, because
 * anything else genuinely is a bug.
 */
export function creditExhaustionResponse(
  error: unknown,
  audience: "operator" | "tenant",
): Response | null {
  // The trial spend ceiling throws before generation for the same class of
  // reason (AI is unavailable on OUR side, for a billing reason), so it gets
  // the same honest plain-text treatment rather than a generic 500. 402
  // Payment Required is the accurate status and matches the rest of the
  // billing gates (lib/billing/enforcement.ts).
  if (isAiSpendLimitError(error)) {
    return new Response(spendLimitMessage(error), {
      status: 402,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  // A blocking integrity check is a refusal to publish, not a server fault.
  // 422 is the accurate status: the request was well formed, the result was
  // unprocessable by our own standard.
  if (isEstimateIntegrityError(error)) {
    return new Response(AI_ESTIMATE_REVIEW_MESSAGE, {
      status: 422,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  if (!isCreditBalanceError(error)) return null;
  const message =
    audience === "operator"
      ? AI_CREDITS_EXHAUSTED_MESSAGE
      : AI_CAPACITY_PAUSED_MESSAGE;
  return new Response(message, {
    status: 503,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

/**
 * For chat panels: should this streamed error render verbatim?
 *
 * True for the "AI is unavailable" classes (gateway credit exhaustion, a call
 * the spend gate refused, and the public estimator's closed answer) and for a
 * blocking integrity refusal. All are real, actionable causes; everything
 * else stays masked behind the panel's generic copy.
 *
 * The name is narrower than the behavior. It predates the other classes and
 * is pinned by source-scanning tests (tests/platform/ai-stream-error.test.ts,
 * tests/platform/ai-unavailable-truth.test.ts) that assert panels call it by
 * this exact name, so renaming it would be churn across six call sites for no
 * behavior change. What it answers is the question in the first line above.
 */
export function isCreditsExhaustedMessage(
  message: string | null | undefined,
): boolean {
  if (!message) return false;
  return (
    message.includes("credit balance is at zero") ||
    message.includes("service limit on our side") ||
    message.includes("would not stand behind the numbers") ||
    message.startsWith(AI_SPEND_LIMIT_PREFIX) ||
    message === PUBLIC_ESTIMATOR_CLOSED_MESSAGE
  );
}
