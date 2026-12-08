// lib/estimator-boost.ts
//
// Pure ranking helpers for RRF candidates from hybrid search. The taxonomy
// boost runs behind ESTIMATOR_TAXONOMY_BOOST. Provenance weighting runs on
// every retrieval path so first-party estimator intelligence ranks above
// generic reference prose when semantic scores are otherwise close.

import {
  axisMatch,
  BOOST_AXES,
  type PredictedTaxonomy,
} from './estimator-taxonomy';

export interface CandidateChunk {
  id: string;
  score: number;
  sourceClass?: string | null;
  documentType?: string | null;
  taxonomy: {
    department?: string[];
    format?: string[];
    market?: string[];
    topic?: string[];
  };
}

const PROVENANCE_WEIGHTS = {
  sourceClass: {
    curated_bid_strategy: 1.2,
    field_intelligence: 1.15,
  },
  documentType: {
    estimator_control_contract: 1.2,
    estimator_validation_checklist: 1.15,
    estimator_multiplier_reference: 1.15,
    estimator_signal_matrix: 1.15,
  },
} as const;

export function applyProvenanceWeight(
  candidates: CandidateChunk[],
): CandidateChunk[] {
  return candidates
    .map((candidate) => {
      const factor =
        (candidate.sourceClass
          ? PROVENANCE_WEIGHTS.sourceClass[
              candidate.sourceClass as keyof typeof PROVENANCE_WEIGHTS.sourceClass
            ]
          : undefined) ??
        (candidate.documentType
          ? PROVENANCE_WEIGHTS.documentType[
              candidate.documentType as keyof typeof PROVENANCE_WEIGHTS.documentType
            ]
          : undefined) ??
        1;

      return { ...candidate, score: candidate.score * factor };
    })
    .sort((a, b) => b.score - a.score);
}

export function boostFactor(
  chunk: CandidateChunk['taxonomy'],
  predicted: PredictedTaxonomy,
  alpha: number,
): number {
  let factor = 1;
  for (const axis of BOOST_AXES) {
    const m = axisMatch(chunk[axis] ?? [], predicted[axis] ?? []);
    factor *= 1 + alpha * m;
  }
  return factor;
}

export function applyBoost(
  candidates: CandidateChunk[],
  predicted: PredictedTaxonomy,
  alpha: number,
): CandidateChunk[] {
  return [...candidates]
    .map((c) => ({ ...c, score: c.score * boostFactor(c.taxonomy, predicted, alpha) }))
    .sort((a, b) => b.score - a.score);
}
