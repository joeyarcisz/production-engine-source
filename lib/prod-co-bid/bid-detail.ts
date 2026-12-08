/**
 * Shaping for one bid's scenario comparison.
 *
 * The three-tier system is the feature this product is built around: A Lean,
 * B Base, C Elevated, priced against the same brief, sent as one link, and
 * mutually exclusive on approval. It already works in GLM's admin. This module
 * carries the display shape forward into the tenant-facing product without
 * touching the live surface underneath it.
 *
 * The scenario names and postures are deliberately duplicated from the private
 * SCENARIO_META table in components/admin/BidScenarioEstimates.tsx rather than
 * extracted, because extracting would mean editing a live revenue path to
 * serve a product that has no customers yet. Duplication that nobody checks is
 * how two systems quietly disagree, so __tests__/prod-co-bid-detail.test.ts
 * parses that component's source and fails if the names drift apart.
 *
 * The tone classes are NOT carried over. Admin renders each tier in a tinted
 * badge; the product's surface is paper, where those pale accents wash out,
 * and its design thesis is a quiet ledger with weight on the money rather than
 * on decoration.
 */
import type { ScenarioEstimateSanityCheck } from "@/lib/scenario-estimate-sanity";
import { isRecommendedScenario } from "@/lib/scenario-options";

export interface ScenarioMeta {
  name: string;
  posture: string;
  note: string;
}

/** Mirrors SCENARIO_META in components/admin/BidScenarioEstimates.tsx. */
const SCENARIO_META: Record<string, ScenarioMeta> = {
  A: {
    name: "Lean",
    posture: "Lowest exposure",
    note: "Smallest viable production path.",
  },
  B: {
    name: "Base",
    posture: "Recommended",
    note: "Balanced creative ambition and operating control.",
  },
  C: {
    name: "Elevated",
    posture: "Highest ambition",
    note: "Premium path with more margin and logistics pressure.",
  },
};

export function scenarioMeta(label: string): ScenarioMeta {
  return (
    SCENARIO_META[label.toUpperCase()] ?? {
      name: label.toUpperCase(),
      posture: "Scenario",
      note: "Alternative production pathway.",
    }
  );
}

export interface ScenarioInput {
  id: string;
  label: string;
  title: string;
  description: string | null;
  total: number;
  estimate: {
    id: string;
    estimateNumber: string;
    createdAt: Date;
  } | null;
}

export type RangeVerdict =
  | { state: "in_range"; message: string }
  | { state: "review"; message: string };

export interface ScenarioView {
  id: string;
  label: string;
  meta: ScenarioMeta;
  isRecommended: boolean;
  description: string | null;
  /** Null when the scenario has no estimate or carries no positive total. */
  totalCents: number | null;
  /** Dollars carrying cents, matching the BidScenario.total column. */
  total: number | null;
  estimateNumber: string | null;
  generatedAt: Date | null;
  rangeVerdict: RangeVerdict | null;
}

/**
 * Read a sanity check into a verdict the page can render.
 *
 * `no_target_range` produces null rather than a neutral badge. The brief named
 * no budget, so there is nothing to be inside or outside of, and a badge
 * reading "no range" is noise on every scenario of every brief that skipped
 * the field.
 */
export function readRangeVerdict(
  check: ScenarioEstimateSanityCheck | null,
): RangeVerdict | null {
  if (!check || check.status === "no_target_range") return null;
  return check.reviewRequired
    ? { state: "review", message: check.message }
    : { state: "in_range", message: check.message };
}

/**
 * A scenario is priced only when it has an estimate AND a positive total. A
 * row exists before it is costed, and "$0.00" next to a real sibling reads as
 * "this option is free".
 */
function pricedTotal(scenario: ScenarioInput): number | null {
  if (!scenario.estimate) return null;
  if (!Number.isFinite(scenario.total) || scenario.total <= 0) return null;
  return scenario.total;
}

export function toScenarioView(
  scenario: ScenarioInput,
  check: ScenarioEstimateSanityCheck | null,
): ScenarioView {
  const total = pricedTotal(scenario);
  return {
    id: scenario.id,
    label: scenario.label.toUpperCase(),
    meta: scenarioMeta(scenario.label),
    isRecommended: isRecommendedScenario(scenario.label),
    description: scenario.description,
    total,
    // Rounded at the boundary, not accumulated. Callers that need integer
    // cents get them here rather than each doing their own multiply.
    totalCents: total === null ? null : Math.round(total * 100),
    estimateNumber: scenario.estimate?.estimateNumber ?? null,
    generatedAt: scenario.estimate?.createdAt ?? null,
    rangeVerdict: readRangeVerdict(check),
  };
}

/**
 * The three options a bid is built from, in the order they are shown.
 *
 * One list, because the ordering, the builder's `?option=` check, and the API's
 * accepted labels are the same fact. A fourth label added in one place and not
 * the others produces a scenario that saves and then sorts to the end unnamed.
 */
export const SCENARIO_LABELS = ["A", "B", "C"] as const;
export type ScenarioLabel = (typeof SCENARIO_LABELS)[number];

/** A Lean before B Base before C Elevated, with anything unknown after. */
export function orderScenarios(views: ScenarioView[]): ScenarioView[] {
  const rank = (label: string) => {
    const i = (SCENARIO_LABELS as readonly string[]).indexOf(label);
    return i === -1 ? 99 : i;
  };
  return [...views].sort(
    (a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label),
  );
}

