export interface ScenarioDollarRange {
  min: number;
  max: number;
  sourceText: string;
}

export type ScenarioEstimateRangeStatus =
  | "within_range"
  | "below_range"
  | "above_range"
  | "no_target_range";

export interface ScenarioEstimateSanityCheck {
  kind: "scenario_target_range";
  status: ScenarioEstimateRangeStatus;
  reviewRequired: boolean;
  targetRange: { min: number; max: number } | null;
  total: number;
  delta: number;
  message: string;
}

const RANGE_RE =
  /\$\s*([\d][\d,]*(?:\.\d+)?)\s*(k)?\s*(?:-|\u2013|\u2014|to)\s*\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k)?/gi;

function parseDollarAmount(value: string, suffix?: string): number {
  const parsed = Number(value.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return Number.NaN;
  return Math.round(suffix ? parsed * 1000 : parsed);
}

export function formatDollar(value: number): string {
  return `$${value.toLocaleString("en-US")}`;
}

function scoreRangeContext(context: string, index: number, textLength: number): number {
  const lower = context.toLowerCase();
  let score = textLength > 0 ? index / textLength : 0;

  if (/\btarget(?:\s+(?:budget|cost|price|pricing|range|total))?\b/.test(lower)) {
    score += 14;
  }
  if (/\b(estimate|estimated|range|posture|price|pricing|total|land|lands|approximately|approx|around|recommended|base|lean|elevated|professional)\b/.test(lower)) {
    score += 5;
  }
  if (/\b(client|stated|requested|raw|brief|guidance)\b.{0,60}\b(budget|range)\b/.test(lower)) {
    score -= 6;
  }
  if (/\b(cannot|can't|does not|doesn't|do not|not)\b.{0,60}\b(cover|fit|achieve)\b/.test(lower)) {
    score -= 8;
  }
  if (/\b(budget gap warning|stated budget|client's stated budget)\b/.test(lower)) {
    score -= 10;
  }

  return score;
}

export function extractScenarioTargetRange(
  text: string | null | undefined,
): ScenarioDollarRange | null {
  if (!text) return null;

  const candidates: Array<ScenarioDollarRange & { score: number; index: number }> = [];
  for (const match of text.matchAll(RANGE_RE)) {
    const index = match.index ?? 0;
    const first = parseDollarAmount(match[1], match[2]);
    const second = parseDollarAmount(match[3], match[4]);
    if (!Number.isFinite(first) || !Number.isFinite(second)) continue;
    if (first < 1000 || second < 1000) continue;

    const min = Math.min(first, second);
    const max = Math.max(first, second);
    const contextStart = Math.max(0, index - 140);
    const contextEnd = Math.min(text.length, index + match[0].length + 140);
    const context = text.slice(contextStart, contextEnd);

    candidates.push({
      min,
      max,
      sourceText: match[0],
      index,
      score: scoreRangeContext(context, index, text.length),
    });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.index - a.index;
  });

  const best = candidates[0];
  return best
    ? { min: best.min, max: best.max, sourceText: best.sourceText }
    : null;
}

export function buildScenarioEstimateSanityCheck({
  scenarioLabel,
  targetRange,
  total,
}: {
  scenarioLabel: string;
  targetRange: ScenarioDollarRange | null;
  total: number;
}): ScenarioEstimateSanityCheck {
  const label = scenarioLabel.toUpperCase();
  if (!targetRange) {
    return {
      kind: "scenario_target_range",
      status: "no_target_range",
      reviewRequired: false,
      targetRange: null,
      total,
      delta: 0,
      message: `Scenario ${label} did not include a target dollar range.`,
    };
  }

  const rangeText = `${formatDollar(targetRange.min)}-${formatDollar(targetRange.max)}`;
  if (total < targetRange.min) {
    const delta = targetRange.min - total;
    return {
      kind: "scenario_target_range",
      status: "below_range",
      reviewRequired: true,
      targetRange: { min: targetRange.min, max: targetRange.max },
      total,
      delta,
      message: `Scenario ${label} estimate is ${formatDollar(delta)} below its ${rangeText} target range. Producer review required before sending.`,
    };
  }

  if (total > targetRange.max) {
    const delta = total - targetRange.max;
    return {
      kind: "scenario_target_range",
      status: "above_range",
      reviewRequired: true,
      targetRange: { min: targetRange.min, max: targetRange.max },
      total,
      delta,
      message: `Scenario ${label} estimate is ${formatDollar(delta)} above its ${rangeText} target range. Producer review required before sending.`,
    };
  }

  return {
    kind: "scenario_target_range",
    status: "within_range",
    reviewRequired: false,
    targetRange: { min: targetRange.min, max: targetRange.max },
    total,
    delta: 0,
    message: `Scenario ${label} estimate is inside its ${rangeText} target range.`,
  };
}

export function parseScenarioEstimateSanityCheckFromNotes(
  notes: string | null | undefined,
): ScenarioEstimateSanityCheck | null {
  if (!notes) return null;
  try {
    const parsed = JSON.parse(notes) as {
      estimateSanityCheck?: ScenarioEstimateSanityCheck;
    };
    const check = parsed.estimateSanityCheck;
    if (!check || check.kind !== "scenario_target_range") return null;
    return check;
  } catch {
    return null;
  }
}

export function scenarioEstimateRequiresReview(
  notes: string | null | undefined,
): boolean {
  return parseScenarioEstimateSanityCheckFromNotes(notes)?.reviewRequired === true;
}
