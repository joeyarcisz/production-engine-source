import type { ScenarioEstimateRangeLineItem } from "./scenario-estimate-reconciliation";

/**
 * Deterministic provenance labelling, applied between generation and the
 * publishable-integrity gate.
 *
 * WHY THIS EXISTS:
 *
 * `provenance_coverage` in estimator-behavior-checks.ts is a BLOCKING check. It
 * fails when a line carries no `rateBasis`/`sourceClass`, and it also fails when
 * a line IS marked `estimator_assumption` but no warning names it. Both are
 * disclosure failures, not pricing failures.
 *
 * The estimator prompt already orders the model to label every line
 * (lib/estimator-prompt.ts, "RATE PROVENANCE ON EVERY LINE"). Models comply
 * unevenly. Allowance-shaped lines are the reliable miss: on live production
 * 2026-08-06, two consecutive public runs of the same beverage-commercial brief
 * both failed on wardrobe/props allowance lines, and the visitor got an
 * HTTP 500. A prompt instruction is not an enforcement mechanism.
 *
 * The fix is deterministic rather than another model call, because the defect is
 * a MISSING LABEL, not a wrong number. This module never writes, moves, or
 * derives a dollar figure. It states, in the estimate itself, that a line the
 * model could not ground is an assumption, and it drops the line's confidence to
 * `low` so the label and the confidence agree.
 *
 * Direction of failure matters: labelling an unlabelled line as an assumption
 * understates confidence. The opposite default, treating silence as a grounded
 * rate, is exactly the confident-fake-pricing failure that GLM's own fine-tune
 * run was rejected for (see ~/Desktop/GLM-Qwen3-Finetune/CURRENT_TRAINING_STATUS.md,
 * and the same reasoning in GLM Admin's lib/bid-provenance.ts). So an
 * unrecognized line is an assumption by default.
 *
 * What this module deliberately does NOT do: invent a `rateBasis` that names a
 * rate table, a market, or a document. The basis it writes says the line is
 * unsourced, which is the true statement.
 */

/** The label a line gets when the model left its provenance blank. */
export const ASSUMPTION_SOURCE_CLASS = "estimator_assumption";

/**
 * Written into `rateBasis` when the model supplied none. It names no rate table,
 * market, or document on purpose: the point is to say "this is not sourced",
 * not to manufacture a source that would satisfy the check dishonestly.
 */
export const ASSUMPTION_RATE_BASIS =
  "Estimator assumption; not matched to a rate reference. Producer must confirm.";

/**
 * Source classes that cannot be true on a self-serve estimate.
 *
 * `tenant_rate_card` means "an entry from the company rate-card block injected
 * into this prompt". The public estimator injects no such block, because there
 * is no workspace and no company. A line claiming it is claiming a source that
 * does not exist.
 *
 * The model does this unprompted: live runs on 2026-08-06 produced 1 to 5
 * such lines per estimate across three different briefs. The prompt already
 * defines the term correctly, which is the point. A prompt definition is not an
 * enforcement mechanism, so this is enforced here, where prompt drift and model
 * upgrades cannot reach it. Same reasoning as GLM Admin's lib/bid-provenance.ts.
 */
export const IMPOSSIBLE_SELF_SERVE_SOURCE_CLASSES = new Set(["tenant_rate_card"]);

export type ProvenanceNormalizationResult = {
  /** Lines that had no usable rateBasis/sourceClass and were labelled here. */
  labelledLineNames: string[];
  /** Assumption lines that had no warning naming them, and now do. */
  flaggedLineNames: string[];
  warnings: string[];
};

function isBlank(value: string | null | undefined): boolean {
  return !value || value.trim().length === 0;
}

/**
 * The warning text for one assumption line.
 *
 * It must contain the line name verbatim: `provenance_coverage` clears a line
 * only when some warning contains `line.name` case-insensitively, so the name is
 * the join key between the line and its disclosure, not decoration.
 */
export function assumptionWarningFor(lineName: string): string {
  return `Estimator assumption: "${lineName}" is not matched to a rate reference. Confirm it against a real quote before sending this to a client.`;
}

function warningsName(warnings: string[], lineName: string): boolean {
  const needle = lineName.toLowerCase();
  return warnings.some((warning) => warning.toLowerCase().includes(needle));
}

/**
 * Label unsourced lines and make sure every assumption line is disclosed in
 * `warnings`.
 *
 * Mutates `lines` in place (the finalizer already owns a structuredClone of the
 * estimate) and returns the warnings to publish, deduplicated against what is
 * already there.
 *
 * `lines` may span all three paths. The same line name can legitimately appear
 * in more than one path, so warnings are deduplicated by name and one warning
 * covers every occurrence.
 */
export function normalizeLineProvenance(
  lines: ScenarioEstimateRangeLineItem[],
  existingWarnings: string[],
): ProvenanceNormalizationResult {
  const labelledLineNames: string[] = [];
  const flaggedLineNames: string[] = [];

  for (const line of lines) {
    const missingBasis = isBlank(line.rateBasis);
    const missingClass = isBlank(line.sourceClass);
    // A source that cannot exist on this surface is worse than a missing one:
    // it is a false citation. Drop the claimed basis with it, because that
    // basis describes the source that is not there.
    const impossibleClass =
      !missingClass &&
      IMPOSSIBLE_SELF_SERVE_SOURCE_CLASSES.has(line.sourceClass as string);

    if (missingBasis || missingClass || impossibleClass) {
      if (missingBasis || impossibleClass) line.rateBasis = ASSUMPTION_RATE_BASIS;
      // A line the model could not attribute is an assumption, whichever half
      // of the pair it left blank. Keeping a stated sourceClass while inventing
      // a basis would let "official_rate_reference" survive with no reference.
      line.sourceClass = ASSUMPTION_SOURCE_CLASS;
      line.confidence = "low";
      if (!labelledLineNames.includes(line.name)) {
        labelledLineNames.push(line.name);
      }
    }
  }

  // Second pass, after labelling: every assumption line needs a warning naming
  // it, including the ones the model marked as assumptions itself.
  const warnings = [...existingWarnings];
  for (const line of lines) {
    if (line.sourceClass !== ASSUMPTION_SOURCE_CLASS) continue;
    if (warningsName(warnings, line.name)) continue;
    warnings.push(assumptionWarningFor(line.name));
    if (!flaggedLineNames.includes(line.name)) {
      flaggedLineNames.push(line.name);
    }
  }

  return { labelledLineNames, flaggedLineNames, warnings };
}
