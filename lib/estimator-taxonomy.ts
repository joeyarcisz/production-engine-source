// lib/estimator-taxonomy.ts
//
// Single source of truth for the estimator taxonomy. Imported by the
// query classifier, the ingestion script, the eval runner, and tests.

export const DEPT_VALUES = [
  'pre-prod', 'talent', 'camera', 'grip-elec', 'art-wardrobe',
  'production', 'post', 'overhead', 'cross',
] as const;

export const FORMAT_VALUES = [
  'motion', 'stills', 'post', 'cross',
] as const;

export const MARKET_VALUES = [
  'DFW', 'national', 'coastal', 'union', 'non-union', 'cross',
] as const;

// Topic axis added 2026-05-20 after Phase 0 baseline showed the closed
// 3-axis schema did not cover content-type distinctions. See design doc
// Section 12 and resume notes for the decision and synthesis evidence.
export const TOPIC_VALUES = [
  'commercial', 'branded', 'feature', 'tv', 'incentives', 'cross',
] as const;

export const BOOST_AXES = ['department', 'format', 'market', 'topic'] as const;

export type Department = typeof DEPT_VALUES[number];
export type Format = typeof FORMAT_VALUES[number];
export type Market = typeof MARKET_VALUES[number];
export type Topic = typeof TOPIC_VALUES[number];
export type BoostAxis = typeof BOOST_AXES[number];

export interface Taxonomy {
  department?: Department[];
  format?: Format[];
  market?: Market[];
  topic?: Topic[];
}

// Predicted taxonomy from the classifier always has all four axes set,
// even if to an empty array (meaning "no signal on this axis").
export interface PredictedTaxonomy {
  department: Department[];
  format: Format[];
  market: Market[];
  topic: Topic[];
}

/**
 * Per-axis overlap between a chunk's tags and the predicted intent.
 *
 *   - Either side empty: 0 (no signal, no boost contribution).
 *   - "cross" on either side: 0 (neutral, no boost contribution).
 *   - Otherwise: |intersection| / max(|chunk|, |predicted|).
 *
 * "cross" semantics revised 2026-05-20 from "matches anything (1)" to
 * "neutral (0)" after Phase 2 first-pass eval showed the original
 * semantics caused cross-tagged chunks (20-47% of corpus by axis) to
 * dominate top results via multiplicative boost across multiple axes,
 * tanking precision/recall (random p@5 0.17->0.13, cross-section r@5
 * 0.24->0.10). The new semantics let cross-tagged chunks compete on
 * their non-cross axes only and recover when the query also spans them.
 */
export function axisMatch(chunkTags: string[], predicted: string[]): number {
  if (chunkTags.length === 0 || predicted.length === 0) return 0;
  if (chunkTags.includes('cross') || predicted.includes('cross')) return 0;
  const intersection = chunkTags.filter(t => predicted.includes(t)).length;
  return intersection / Math.max(chunkTags.length, predicted.length);
}
