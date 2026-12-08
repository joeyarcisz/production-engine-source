/**
 * Deterministic scope-read math (Phase 5). Pure, integer-cents, no model money.
 *
 *  - `scopeBands` turns a SERVER-computed base total into directional
 *    Low/Base/High bands. This is the numbers-first preview; Phase 6 supersedes
 *    it with three independently-generated, server-recomputed A/B/C scenarios
 *    (the money spine). Keeping the band math here (not in the model) preserves
 *    C2: model arithmetic never becomes financial truth.
 *  - `computeConfidence` produces a REAL, signal-backed confidence % + readiness
 *    grade from the inputs available at Phase 5 (extraction success, brief
 *    completeness, budget-anchor clarity, unresolved unknowns, rate-source
 *    quality). Phase 6 refines the formula and lights up the similar-job-memory
 *    signal (which ships in Phase 13); Phase 5 uses only what it can back.
 */
import { applyBps, assertCents } from "../money";
import type { ScopeConfidence } from "./schemas";

export interface ScopeBands {
  lowCents: number;
  baseCents: number;
  highCents: number;
}

/** Low = 85% of base, High = 125% of base, fixed directional bands. */
const LOW_BAND_BPS = 8500;
const HIGH_BAND_BPS = 12500;

export function scopeBands(baseCents: number): ScopeBands {
  assertCents(baseCents, "scopeBands base");
  return {
    lowCents: applyBps(baseCents, LOW_BAND_BPS),
    baseCents,
    highCents: applyBps(baseCents, HIGH_BAND_BPS),
  };
}

export type Completeness = "sparse" | "partial" | "rich";
export type RateSourceQuality = "curated" | "baseline" | "assumption";

export interface ConfidenceInputs {
  /** Extraction produced trustworthy text (not quarantined / manual review). */
  extractionOk: boolean;
  /** How much the parsed brief actually pinned down. */
  completeness: Completeness;
  /** The brief named a budget number/range. */
  hasBudgetAnchor: boolean;
  /** Count of unresolved unknowns (open questions). */
  openQuestionCount: number;
  /** Best rate evidence the estimate leaned on. */
  rateSourceQuality: RateSourceQuality;
}

export function gradeForPercent(percent: number): "A" | "B" | "C" | "D" {
  if (percent >= 80) return "A";
  if (percent >= 60) return "B";
  if (percent >= 40) return "C";
  return "D";
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/** A real confidence read from the Phase-5 signals, no theater. */
export function computeConfidence(inputs: ConfidenceInputs): ScopeConfidence {
  const signals: { key: string; detail: string }[] = [];
  let percent = 40;

  if (inputs.extractionOk) {
    percent += 15;
    signals.push({ key: "extraction", detail: "Intake extracted cleanly." });
  } else {
    percent -= 20;
    signals.push({ key: "extraction", detail: "Intake degraded to manual review; numbers are provisional." });
  }

  const completenessBonus = inputs.completeness === "rich" ? 20 : inputs.completeness === "partial" ? 10 : 0;
  percent += completenessBonus;
  signals.push({ key: "brief_completeness", detail: `Brief completeness: ${inputs.completeness}.` });

  if (inputs.hasBudgetAnchor) {
    percent += 10;
    signals.push({ key: "budget_anchor", detail: "Brief named a budget anchor." });
  } else {
    signals.push({ key: "budget_anchor", detail: "No budget anchor in the brief." });
  }

  const rateBonus = inputs.rateSourceQuality === "curated" ? 15 : inputs.rateSourceQuality === "baseline" ? 8 : 0;
  percent += rateBonus;
  signals.push({ key: "rate_source", detail: `Rate source quality: ${inputs.rateSourceQuality}.` });

  if (inputs.openQuestionCount > 0) {
    const penalty = Math.min(inputs.openQuestionCount * 4, 20);
    percent -= penalty;
    signals.push({ key: "open_questions", detail: `${inputs.openQuestionCount} unresolved unknown(s).` });
  }

  percent = Math.round(clamp(percent, 0, 100));
  return { percent, grade: gradeForPercent(percent), signals };
}
