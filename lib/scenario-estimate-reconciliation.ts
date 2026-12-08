import { PERCENT_RATE_TYPES } from "@/lib/catalog-constants";

export type ScenarioEstimateRangeLineItem = {
  name: string;
  category:
    | "ABOVE_THE_LINE"
    | "PRE_PRO"
    | "CREW"
    | "LOCATION"
    | "TRAVEL"
    | "TALENT"
    | "MATERIALS"
    | "STUDIO"
    | "ART_DEPARTMENT"
    | "GEAR"
    | "VEHICLE"
    | "CATERING"
    | "SAFETY"
    | "EDITORIAL"
    | "VFX"
    | "AUDIO_POST"
    | "COLOR"
    | "GRAPHICS"
    | "MUSIC"
    | "RIGHTS"
    | "DATA_SERVICES"
    | "DELIVERABLES"
    | "PRODUCTION_FEE"
    | "INSURANCE"
    | "PAYROLL"
    | "POST";
  department: string;
  rateType:
    | "DAY"
    | "HOUR"
    | "FLAT"
    | "PER_MILE"
    | "PERCENT_OF_TOTAL"
    | "PERCENT_OF_BTL"
    | "PERCENT_OF_PAYROLL";
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  notes: string | null;
  baseRate?: number | null;
  markupPercent?: number | null;
  isOwnerLabor?: boolean | null;
  rateBasis?: string | null;
  sourceClass?: string | null;
  sourceDocument?: string | null;
  confidence?: "high" | "medium" | "low" | null;
};

export type ScenarioEstimateRangeData = {
  lineItems: ScenarioEstimateRangeLineItem[];
  warnings: string[];
  assumptions: string[];
};

export type ScenarioEstimatePercentRateNormalizationResult = {
  normalizedLineCount: number;
  normalizedLineNames: string[];
};

export type SyntheticEstimateLineAssessment = {
  semanticCandidate: boolean;
  explicitlyNamedByAuthoritativeSource: boolean;
  ungroundedSynthetic: boolean;
};

const BALANCING_MECHANISM_RE =
  /\b(?:adjustment|balanc(?:e|ing)|alignment|reserve|allowance|gap\s*fill|plug|true[-\s]?up)\b/i;
const BALANCING_CONTEXT_RE =
  /\b(?:budget|estimate|cost|price|pricing|package|range|scope|target|gap|rush|delivery|contingency)\b/i;

function normalizeGroundingText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function authoritativeSourceNamesLine(
  lineName: string,
  authoritativeSourceText: string,
): boolean {
  const normalizedName = normalizeGroundingText(lineName);
  if (!normalizedName) return false;
  return normalizeGroundingText(authoritativeSourceText).includes(normalizedName);
}

/**
 * Detects flat-dollar balancing mechanisms by meaning, not a list of known
 * labels. Generated provenance and warnings are intentionally not inputs:
 * only authoritative user text can ground an otherwise suspicious line.
 */
export function assessSyntheticEstimateLine(args: {
  line: Pick<ScenarioEstimateRangeLineItem, "name" | "rateType">;
  authoritativeSourceText: string;
}): SyntheticEstimateLineAssessment {
  const flatDollarLine = args.line.rateType === "FLAT";
  const semanticCandidate =
    flatDollarLine &&
    BALANCING_MECHANISM_RE.test(args.line.name) &&
    BALANCING_CONTEXT_RE.test(args.line.name);
  const explicitlyNamedByAuthoritativeSource =
    semanticCandidate &&
    authoritativeSourceNamesLine(
      args.line.name,
      args.authoritativeSourceText,
    );
  return {
    semanticCandidate,
    explicitlyNamedByAuthoritativeSource,
    ungroundedSynthetic:
      semanticCandidate && !explicitlyNamedByAuthoritativeSource,
  };
}

const isPercentLine = (rateType: string): boolean =>
  (PERCENT_RATE_TYPES as string[]).includes(rateType);

const PAYROLL_BASE_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "TALENT",
  "ART_DEPARTMENT",
  "SAFETY",
]);
const BTL_EXCLUDED_CATEGORIES = new Set([
  "ABOVE_THE_LINE",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
]);

export function normalizeScenarioEstimatePercentRates(
  estimateData: ScenarioEstimateRangeData,
): ScenarioEstimatePercentRateNormalizationResult {
  const normalizedLineNames: string[] = [];

  estimateData.lineItems = estimateData.lineItems.map((line) => {
    if (!isPercentLine(line.rateType) || !Number.isFinite(line.unitRate)) {
      return line;
    }

    const normalizedUnitRate = Math.min(
      100,
      Math.max(0, Math.round(line.unitRate)),
    );
    if (normalizedUnitRate === line.unitRate) return line;

    normalizedLineNames.push(line.name);
    return {
      ...line,
      unitRate: normalizedUnitRate,
      lineTotal: 0,
    };
  });

  return {
    normalizedLineCount: normalizedLineNames.length,
    normalizedLineNames,
  };
}

function costTotal(line: ScenarioEstimateRangeLineItem): number {
  if (line.baseRate == null) return line.lineTotal;
  const rate = line.rateType === "PER_MILE" ? line.baseRate / 100 : line.baseRate;
  return Math.round(rate * line.quantity * line.days);
}

function percentReferenceTotal(
  rateType: ScenarioEstimateRangeLineItem["rateType"],
  items: ScenarioEstimateRangeLineItem[],
): number {
  const nonPercent = items.filter((line) => !isPercentLine(line.rateType));
  if (rateType === "PERCENT_OF_PAYROLL") {
    return nonPercent
      .filter((line) => !line.isOwnerLabor)
      .filter((line) => PAYROLL_BASE_CATEGORIES.has(line.category))
      .reduce((sum, line) => sum + costTotal(line), 0);
  }
  if (rateType === "PERCENT_OF_BTL") {
    return nonPercent
      .filter((line) => !BTL_EXCLUDED_CATEGORIES.has(line.category))
      .reduce((sum, line) => sum + costTotal(line), 0);
  }
  return nonPercent.reduce((sum, line) => sum + line.lineTotal, 0);
}

export function computeScenarioEstimateDraftTotal(
  items: ScenarioEstimateRangeLineItem[],
): number {
  const base = percentReferenceTotal("PERCENT_OF_TOTAL", items);
  let percentSum = 0;
  for (const li of items) {
    if (!isPercentLine(li.rateType)) continue;
    percentSum += Math.round(
      (percentReferenceTotal(li.rateType, items) * li.unitRate) / 100,
    );
  }
  return base + percentSum;
}
