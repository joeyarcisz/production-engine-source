import type { ProductionRatesProfile } from "@/lib/production-rates-kb";

export async function buildScopeProductionRatesContext({
  query: _query,
  maxChars: _maxChars = 4500,
  profile: _profile,
  includeRateMentions: _includeRateMentions = true,
  topK: _topK,
  route: _route,
}: {
  query: string;
  maxChars?: number;
  profile?: ProductionRatesProfile;
  includeRateMentions?: boolean;
  topK?: number;
  route: string;
}): Promise<string> {
  // This shared store prioritizes GLM historical field evidence. Preserve it
  // for offline curation, but never query it from tenant generation.
  return "";
}
