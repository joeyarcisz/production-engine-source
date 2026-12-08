/**
 * First-party estimate calibration: score a generated grand total against
 * historical BlinkBid archetype dollar bands.
 *
 * Pure functions only; no filesystem or network I/O. Band data is imported
 * from the generated module produced by scripts/build-blinkbid-calibration.ts.
 */

import { BLINKBID_ARCHETYPE_BANDS } from "./estimator-calibration-data";

export type ArchetypeBand = {
  archetype: string;
  records: number;
  minTotal: number;
  p25Total: number;
  medianTotal: number;
  p75Total: number;
  maxTotal: number;
  commonMechanics: string[];
  commonTerms: string[];
};

export type CalibrationVerdict = {
  archetype: string;
  records: number;
  medianTotal: number;
  p25Total: number;
  p75Total: number;
  position: "below_band" | "within_band" | "above_band";
  multipleOfMedian: number;
  note: string;
};

/** Table order is significant: specific matches are returned in this order. */
const MATCH_TABLE: Array<{ re: RegExp; archetype: string }> = [
  {
    re: /interview|testimonial|talking head|b-roll|broll/i,
    archetype: "interview_broll",
  },
  { re: /drone|aerial|fpv/i, archetype: "drone_aerial" },
  {
    re: /auto|car\b|vehicle|boat|marine|truck/i,
    archetype: "automotive_boat_vehicle",
  },
  { re: /sport|athlet|action/i, archetype: "sports_action" },
  {
    re: /hotel|resort|hospitality|tourism|travel video/i,
    archetype: "hospitality_travel_tourism",
  },
  { re: /fashion|apparel|lookbook|stills/i, archetype: "fashion_stills" },
  {
    re: /health|medical|pharma|clinic|hospital/i,
    archetype: "healthcare_medical",
  },
  {
    re: /food|beverage|restaurant|cpg|product video/i,
    archetype: "cpg_food_beverage",
  },
  { re: /event|conference|summit|gala/i, archetype: "event_conference" },
  {
    re: /gear|camera package|g&e|lighting|grip/i,
    archetype: "camera_ge_lighting_grip",
  },
  {
    re: /commercial|brand|anthem|campaign|spot/i,
    archetype: "commercial_production",
  },
];

const FALLBACK_ARCHETYPE = "general_commercial_service";

function formatUsd(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function bandFor(archetype: string): ArchetypeBand | null {
  const raw = BLINKBID_ARCHETYPE_BANDS[archetype];
  if (!raw) return null;
  return raw as ArchetypeBand;
}

/**
 * Match project type + title keywords to historical archetype bands.
 * Multiple table rows can match; empty specific matches fall back to
 * general_commercial_service when that band exists in the data table.
 */
export function matchCalibrationArchetypes(
  projectType: string,
  title: string,
): ArchetypeBand[] {
  const haystack = `${projectType} ${title}`;
  const matched: ArchetypeBand[] = [];
  const seen = new Set<string>();

  for (const row of MATCH_TABLE) {
    if (!row.re.test(haystack)) continue;
    if (seen.has(row.archetype)) continue;
    const band = bandFor(row.archetype);
    if (!band) continue;
    seen.add(row.archetype);
    matched.push(band);
  }

  if (matched.length === 0) {
    const fallback = bandFor(FALLBACK_ARCHETYPE);
    if (fallback) return [fallback];
    return [];
  }

  return matched;
}

function buildNote(
  position: CalibrationVerdict["position"],
  grandTotal: number,
  n: number,
  med: number,
  p25: number,
  p75: number,
  x: number,
): string {
  const medStr = formatUsd(med);
  const p25Str = formatUsd(p25);
  const p75Str = formatUsd(p75);
  const prefix = `Historical first-party jobs of this shape (${n} records) ran ${medStr} median with a ${p25Str} to ${p75Str} mid-band;`;

  if (position === "above_band") {
    return `${prefix} this estimate is ${x}x the historical median, so confirm the scope drivers are real before sending.`;
  }
  if (position === "below_band") {
    return `${prefix} this estimate sits far below that mid-band, so check that no core line is missing.`;
  }
  if (grandTotal > p75) {
    return `${prefix} this estimate sits above that mid-band.`;
  }
  if (grandTotal < p25) {
    return `${prefix} this estimate sits below that mid-band.`;
  }
  return `${prefix} this estimate sits inside that experience band.`;
}

/**
 * Score grandTotal against the best-matching historical archetype band.
 * When multiple archetypes match, pick the one with the highest records count.
 * Returns null only if no band can be matched or medianTotal is 0.
 */
export function calibrateEstimateTotal(
  projectType: string,
  title: string,
  grandTotal: number,
): CalibrationVerdict | null {
  const bands = matchCalibrationArchetypes(projectType, title);
  if (bands.length === 0) return null;

  let chosen = bands[0];
  for (let i = 1; i < bands.length; i++) {
    if (bands[i].records > chosen.records) chosen = bands[i];
  }

  if (chosen.medianTotal === 0) return null;

  const multipleOfMedian =
    Math.round((grandTotal / chosen.medianTotal) * 10) / 10;

  let position: CalibrationVerdict["position"] = "within_band";
  if (grandTotal < chosen.p25Total * 0.5) {
    position = "below_band";
  } else if (grandTotal > chosen.p75Total * 3) {
    position = "above_band";
  }

  return {
    archetype: chosen.archetype,
    records: chosen.records,
    medianTotal: chosen.medianTotal,
    p25Total: chosen.p25Total,
    p75Total: chosen.p75Total,
    position,
    multipleOfMedian,
    note: buildNote(
      position,
      grandTotal,
      chosen.records,
      chosen.medianTotal,
      chosen.p25Total,
      chosen.p75Total,
      multipleOfMedian,
    ),
  };
}
