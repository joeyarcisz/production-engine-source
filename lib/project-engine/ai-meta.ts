/**
 * Assistant Producer freshness / staleness rules.
 *
 * Every AI-generated section in the brief workspace has an "AI last ran"
 * timestamp and a staleness rule (the underlying inputs changed after the AI
 * ran). These are computed once, server-side, in the brief page (where every
 * timestamp is in hand) and threaded to the client as ISO strings. The old
 * client-side `scopeIsStale` could never fire because the workspace never sees
 * the brief's rawText change, this puts the rule where the data is.
 *
 * Pure and framework-agnostic so the rules are unit-testable.
 */
import type { DealFlag } from "@/lib/project-engine/lifecycle";

/** Per-section AI freshness, serialized for the server -> client boundary. */
export interface AiSectionMeta {
  /** ISO string of when the AI last produced this section. */
  aiRanAt: string | null;
  isStale: boolean;
  /** Short, legible cause shown next to the stale badge. */
  staleReason: string | null;
}

export interface WorkspaceAiMeta {
  parse: AiSectionMeta;
  scope: AiSectionMeta;
  scenarios: AiSectionMeta;
  estimate: AiSectionMeta;
}

/** Integrity signals surfaced as "unverified / mismatch" in the AI layer.
 *  Carries the deriver flags that Prompt 2 intentionally dropped from the
 *  bridge, plus the trustworthy (never-expired) headline. */
export interface WorkspaceIntegrity {
  flags: DealFlag[];
  headlineIsExpired: boolean;
  headlineIsDeclined: boolean;
  headlineEstimateNumber: string | null;
  headlineTotalCents: number | null;
}

/** Strictly-after comparison that is false unless both dates exist. */
export function newer(a: Date | null, b: Date | null): boolean {
  return Boolean(a && b && a.getTime() > b.getTime());
}

const fresh = (
  aiRanAt: Date | null,
  isStale: boolean,
  staleReason: string | null,
): AiSectionMeta => ({
  aiRanAt: aiRanAt?.toISOString() ?? null,
  isStale,
  staleReason: isStale ? staleReason : null,
});

/** Parsed brief / "Assistant Producer read" banner. */
export function parseMeta(
  parsedAt: Date | null,
  inputsChangedAt: Date | null,
): AiSectionMeta {
  return fresh(parsedAt, newer(inputsChangedAt, parsedAt), "Brief edited after this read");
}

/** Scope packet. Stale if the brief was edited, or the producer corrected the
 *  AI read, after the packet was built. */
export function scopeMeta(
  snapAt: Date | null,
  inputsChangedAt: Date | null,
  correctionAt: Date | null,
): AiSectionMeta {
  const correctedAfter = newer(correctionAt, snapAt);
  const editedAfter = newer(inputsChangedAt, snapAt);
  const isStale = Boolean(snapAt) && (correctedAfter || editedAfter);
  return fresh(
    snapAt,
    isStale,
    correctedAfter
      ? "You corrected the AI read after this packet"
      : "Brief edited after this packet",
  );
}

/** A generated estimate. Stale if the scope was regenerated, or the brief
 *  edited, after the estimate was priced. */
export function estimateMeta(
  estimateCreatedAt: Date | null,
  snapAt: Date | null,
  inputsChangedAt: Date | null,
): AiSectionMeta {
  const scopeNewer = newer(snapAt, estimateCreatedAt);
  const briefNewer = newer(inputsChangedAt, estimateCreatedAt);
  const isStale = Boolean(estimateCreatedAt) && (scopeNewer || briefNewer);
  return fresh(
    estimateCreatedAt,
    isStale,
    scopeNewer ? "Scope regenerated after this estimate" : "Brief edited after this estimate",
  );
}

/** Known input chronology only. updatedAt is deliberately not an input: AI
 * persistence, status transitions and sharing also update that timestamp. */
export function buildWorkspaceAiMeta(input: {
  parsedBriefAt: Date | null;
  inputsChangedAt: Date | null;
  scopeCorrectionAt: Date | null;
  snapshotCreatedAt: Date | null;
  estimateCreatedAt: Date | null;
}): WorkspaceAiMeta {
  const latest = (...dates: (Date | null)[]) =>
    dates.reduce<Date | null>((result, date) =>
      date && (!result || date > result) ? date : result, null);
  const scopeInputsAt = latest(input.inputsChangedAt, input.parsedBriefAt);
  const scope = scopeMeta(input.snapshotCreatedAt, scopeInputsAt, input.scopeCorrectionAt);
  if (scope.isStale && newer(input.parsedBriefAt, input.snapshotCreatedAt) &&
      !newer(input.scopeCorrectionAt, input.snapshotCreatedAt)) {
    scope.staleReason = "Brief read again after this packet";
  }
  return {
    parse: parseMeta(input.parsedBriefAt, input.inputsChangedAt),
    scope,
    scenarios: { ...scope },
    estimate: estimateMeta(input.estimateCreatedAt, input.snapshotCreatedAt,
      latest(scopeInputsAt, input.scopeCorrectionAt)),
  };
}
