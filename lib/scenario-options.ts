import { SITE_URL } from "@/lib/data";
/**
 * Helpers for the multi-scenario client approval link ("send all options").
 *
 * Scenario A/B/C labeling is an internal Project Engine categorization. It is
 * allowed to be visible to the client DURING the estimate/approval stage (the
 * whole point of the options link is letting the client compare A/B/C), but it
 * must never become the project's title or carry past approval.
 * `stripScenarioLabel` enforces that at the promotion boundary.
 */

const PUBLIC_BASE_URL = SITE_URL;

/**
 * Remove a trailing ": Scenario X" (or "- Scenario X") suffix from an estimate
 * title so the scenario label never lands in a client-facing project title.
 * Scenario estimates are stored as `${brief.title}: Scenario B` by
 * `lib/scope-estimate-generation.ts`; this strips that back to the campaign
 * name. Returns the original (trimmed) title if stripping would leave it empty,
 * so a hand-edited or oddly-named estimate is never blanked out.
 */
export function stripScenarioLabel(title: string): string {
  const cleaned = title.replace(/\s*[:\-]\s*Scenario\s+[A-C]\b.*$/i, "").trim();
  return cleaned.length > 0 ? cleaned : title.trim();
}

/** Public URL for the multi-scenario options approval page. */
export function optionsUrl(viewToken: string): string {
  return `${PUBLIC_BASE_URL}/estimate/options/${viewToken}`;
}

/** Public URL for the single-estimate approval page. */
export function singleEstimateUrl(viewToken: string): string {
  return `${PUBLIC_BASE_URL}/estimate/${viewToken}`;
}

/** B is the recommended scenario; A is Lean, C is Elevated. */
export function isRecommendedScenario(label: string): boolean {
  return label.toUpperCase() === "B";
}

/**
 * Pick the entry viewToken for the options link: the recommended (B) scenario's
 * token, else the first scenario that has one. The options page accepts ANY
 * sibling token (it loads the whole brief), so this is just the canonical token
 * we hand out.
 */
export function pickEntryViewToken(
  scenarios: { label: string; viewToken: string | null }[],
): string | null {
  const recommended = scenarios.find(
    (s) => isRecommendedScenario(s.label) && s.viewToken,
  );
  if (recommended?.viewToken) return recommended.viewToken;
  return scenarios.find((s) => s.viewToken)?.viewToken ?? null;
}

/**
 * Estimate statuses that represent a live offer the client could still act on.
 * When one scenario is approved, sibling scenario estimates in these states are
 * declined (the options are mutually exclusive: approving one closes the rest).
 * DRAFT (never sent) and already-terminal states (ACCEPTED/DECLINED/EXPIRED)
 * are left untouched.
 */
export const OPEN_OFFER_STATUSES = ["SENT", "REVISION_REQUESTED"] as const;
