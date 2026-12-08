/**
 * Sample estimates for the public /estimator page.
 *
 * Since #1034 the live estimator runs only inside a paid workspace, so a
 * visitor cannot generate one. These are real outputs instead: each brief was
 * run once through the same no-tenant pipeline as /api/estimates/ai
 * (ESTIMATOR_SYSTEM_PROMPT, the shared rate-reference KB, no company rate
 * card), on the date in `generatedOn`. The briefs come from the estimator
 * benchmark (scripts/bench/fixtures.ts). Line totals were recomputed with
 * lib/estimate-money before they were saved, so what the page sums is the
 * server's math, not the model's.
 *
 * Static data on purpose: the marketing estimator stack must never import the
 * database client (tests/platform/marketing-estimator-isolation.test.ts).
 * To refresh a sample, rerun its brief through the public pipeline and
 * replace the file whole. Never edit a number by hand.
 */
import founderStoryDallas from "./founder-story-dallas.json";
import bankTvSpotAustin from "./bank-tv-spot-austin.json";
import conferenceCoverageDallas from "./conference-coverage-dallas.json";

export type SamplePathKey = "minimum" | "right" | "premium";

export type SampleLineItem = {
  name: string;
  category: string;
  department?: string;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  notes: string | null;
  rateBasis: string | null;
};

export type SamplePath = {
  summary: string;
  shootDays: number;
  crewShape: string;
  confidence: "high" | "medium" | "low";
  notIncluded: string[];
  whyTheseNumbers: string;
  lineItems: SampleLineItem[];
};

export type EstimatorSample = {
  /** Stable slug for the picker and analytics. */
  id: string;
  /** Short name of the job, shown on the picker. */
  label: string;
  /** The market the brief names. */
  place: string;
  /** The brief exactly as it was given to the estimator. */
  brief: string;
  /** The day the estimator produced this output (YYYY-MM-DD). */
  generatedOn: string;
  estimate: {
    title: string;
    projectType: string;
    market: string;
    recommendedPath: SamplePathKey;
    recommendationReason: string;
    priceMovers: string[];
    assumptions: string[];
    warnings: string[];
    terms: string[];
    paths: Record<SamplePathKey, SamplePath>;
  };
};

export const ESTIMATOR_SAMPLES: readonly EstimatorSample[] = [
  founderStoryDallas as EstimatorSample,
  bankTvSpotAustin as EstimatorSample,
  conferenceCoverageDallas as EstimatorSample,
];

export const SAMPLE_PATH_ORDER: readonly SamplePathKey[] = ["minimum", "right", "premium"];

export function samplePathTotal(path: SamplePath): number {
  return path.lineItems.reduce((sum, line) => sum + (line.lineTotal || 0), 0);
}
