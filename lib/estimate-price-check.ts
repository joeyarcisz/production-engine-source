/**
 * The estimator's price check, shaped for whoever is looking: where each
 * path's total sits against first-party historical jobs of the same kind
 * (lib/estimator-calibration).
 *
 * The historical dollars are one company's price history, so they leave the
 * server only for a platform owner (lib/platform/access). Everyone else gets
 * the kind of work, how many jobs it draws on, and a position. Browser code
 * imports this module's types only (`import type`), which keeps the band
 * table out of every client bundle; scripts/check-built-price-bands.mjs fails
 * the build if it ever ships.
 */
import { calibrateEstimateTotal } from "./estimator-calibration";
import {
  threePathGrandTotals,
  type EstimateMoneyPathKey,
  type ThreePathEstimateMoneyInput,
} from "./estimate-money";

export type PriceCheckPosition =
  | "far_below"
  | "below"
  | "inside"
  | "above"
  | "far_above";

export type PriceCheck = {
  /** The kind of work, in production words: "Commercial production". */
  kind: string;
  /** How many past jobs of that kind the comparison draws on. */
  jobs: number;
  position: PriceCheckPosition;
  /** Typical price and the middle half of past jobs. Platform owner only. */
  dollars?: { typical: number; low: number; high: number };
};

export type EstimatePriceChecks = Record<EstimateMoneyPathKey, PriceCheck | null>;

export type PriceCheckViewer = { showDollars: boolean };

/** Fail closed: without a positive owner decision, no dollars. */
export const POSITION_ONLY: PriceCheckViewer = { showDollars: false };

/**
 * One label per band in lib/estimator-calibration-data.ts. A band without a
 * label shows no check at all rather than its raw key.
 */
export const PRICE_CHECK_KIND_LABELS: ReadonlyMap<string, string> = new Map([
  ["automotive_boat_vehicle", "Automotive, boats and vehicles"],
  ["camera_ge_lighting_grip", "Camera, lighting and grip"],
  ["commercial_production", "Commercial production"],
  ["cpg_food_beverage", "Food and beverage"],
  ["drone_aerial", "Drone and aerial"],
  ["event_conference", "Events and conferences"],
  ["fashion_stills", "Fashion and stills"],
  ["general_commercial_service", "General production"],
  ["healthcare_medical", "Healthcare and medical"],
  ["hospitality_travel_tourism", "Hospitality and travel"],
  ["interview_broll", "Interviews and B-roll"],
  ["invoice_quick_estimate", "Quick quotes"],
  ["sports_action", "Sports and action"],
  ["travel_location", "Travel and location"],
]);

export function priceCheckFor(
  projectType: string,
  title: string,
  total: number,
  viewer: PriceCheckViewer,
): PriceCheck | null {
  const verdict = calibrateEstimateTotal(projectType, title, total);
  if (!verdict) return null;
  const kind = PRICE_CHECK_KIND_LABELS.get(verdict.archetype);
  if (!kind) return null;

  // The same lines the calibration note draws: "far" means under half the
  // bottom of the middle half, or over three times its top.
  const position: PriceCheckPosition =
    verdict.position === "above_band"
      ? "far_above"
      : verdict.position === "below_band"
        ? "far_below"
        : total > verdict.p75Total
          ? "above"
          : total < verdict.p25Total
            ? "below"
            : "inside";

  const check: PriceCheck = { kind, jobs: verdict.records, position };
  if (viewer.showDollars) {
    check.dollars = {
      typical: verdict.medianTotal,
      low: verdict.p25Total,
      high: verdict.p75Total,
    };
  }
  return check;
}

/** One check per path, against the same totals the estimate screens show. */
export function priceChecksForEstimate(
  estimate: ThreePathEstimateMoneyInput & { projectType?: string },
  viewer: PriceCheckViewer,
): EstimatePriceChecks {
  const projectType = estimate.projectType ?? "";
  const title = estimate.title ?? "";
  const totals = threePathGrandTotals(estimate);
  return {
    minimum: priceCheckFor(projectType, title, totals.minimum, viewer),
    right: priceCheckFor(projectType, title, totals.right, viewer),
    premium: priceCheckFor(projectType, title, totals.premium, viewer),
  };
}
