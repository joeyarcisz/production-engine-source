/**
 * Authenticated-route JEV entry points: the core in lib/jev-core.ts, bound to
 * the ambient workspace. The public estimator imports lib/jev-core.ts
 * directly, because it must never reach tenant scope.
 */
import { getTenant } from "../tenant-context";
import { assertAiSpendAllowed } from "./spend-guard";
import type { AskQuestionInput } from "../estimator-tools";
import {
  gateBriefWithJev as gateBriefCore,
  gateRequestWithJev as gateRequestCore,
  type JevRequestGate,
  reviewEstimateScopeWithJev as reviewEstimateCore,
  reviewScopeWithJev as reviewScopeCore,
  type JevScopeReview,
  type ReviewOptions,
  type ScopeReviewInput,
} from "../jev-core";

export {
  BRIEF_GATE_THRESHOLD,
  JevGateRefusal,
  REQUEST_GATE_THRESHOLD,
  type JevRequestCheck,
  type JevRequestGate,
  JEV_QUESTIONS,
  mergeScopeReviewWarnings,
  type JevScopeReview,
} from "../jev-core";

type BoundOptions = ReviewOptions & {
  /** Test seam; the real spend gate by default. */
  spendGate?: () => Promise<unknown>;
};

/**
 * JEV is a paid call that does not pass through the metered provider, so it
 * runs only when the spend gate would let this caller generate. Otherwise the
 * core sees JEV switched off and takes its own disabled path, and the model
 * call that follows is refused with the gate's own message.
 */
async function bound(options: BoundOptions): Promise<ReviewOptions> {
  const { spendGate = assertAiSpendAllowed, ...rest } = options;
  const tenantId = rest.tenantId ?? getTenant()?.tenantId;
  const env = rest.env ?? process.env;
  // JEV switched off spends nothing, so the gate's database read is skipped.
  if (env.PE_JEV_REVIEW_ENABLED !== "true") return { ...rest, tenantId };
  try {
    await spendGate();
  } catch {
    return { ...rest, tenantId, env: { ...env, PE_JEV_REVIEW_ENABLED: "false" } };
  }
  return { ...rest, tenantId };
}

/** No context or explicit tenant activation means no outbound request. */
export async function reviewScopeWithJev(
  input: ScopeReviewInput,
  options: BoundOptions = {},
): Promise<JevScopeReview> {
  return reviewScopeCore(input, await bound(options));
}

export async function gateBriefWithJev(
  sourceText: string,
  options: BoundOptions = {},
): Promise<AskQuestionInput | null> {
  return gateBriefCore(sourceText, await bound(options));
}

export async function reviewEstimateScopeWithJev(
  estimate: Parameters<typeof reviewEstimateCore>[0],
  sourceText: Parameters<typeof reviewEstimateCore>[1],
  options: BoundOptions = {},
): Promise<void> {
  return reviewEstimateCore(estimate, sourceText, await bound(options));
}

/** The request gate bound to the ambient workspace; see lib/jev-core.ts. */
export async function gateRequestWithJev(
  args: Parameters<typeof gateRequestCore>[0],
  options: BoundOptions = {},
): Promise<JevRequestGate> {
  return gateRequestCore(args, await bound(options));
}
