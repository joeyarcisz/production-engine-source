import type { ScopeIntelligenceProfile } from "@/lib/scope-intelligence-kb";

export async function buildScopeIntelligenceContext({
  query: _query,
  maxChars: _maxChars = 4500,
  profile: _profile,
  topK: _topK,
  route: _route,
}: {
  query: string;
  maxChars?: number;
  profile?: ScopeIntelligenceProfile;
  topK?: number;
  route: string;
}): Promise<string> {
  // This store contains donor/internal client-brief intelligence and has no
  // tenant predicate. Preserve it for offline review, but never query it from
  // tenant generation.
  return "";
}
