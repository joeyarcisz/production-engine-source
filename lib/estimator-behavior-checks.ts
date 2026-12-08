import { calibrateEstimateTotal } from "./estimator-calibration";
import {
  normalizeThreePathEstimateMoney,
  threePathGrandTotals,
  validateThreePathEstimateMoneyConsistency,
} from "./estimate-money";
import {
  ESTIMATE_PATH_KEYS,
  type EstimatePathKey,
  type GenerateEstimateInput,
} from "./estimator-tools";
import { estimateScopeIdentitiesAreEqual } from "./estimate-scope-identity";
import { assessSyntheticEstimateLine } from "./scenario-estimate-reconciliation";

export type BehaviorCheckResult = {
  id: string;
  passed: boolean;
  detail: string;
};

export type BehaviorProbeExpectations = {
  statedBudget?: number;
  /** True when the brief marks the budget as firm / do-not-exceed: Right and
   *  Premium must both land at or below the stated number. */
  hardCeiling?: boolean;
  offCardPatterns?: string[];
  authoritativeSourceText?: string;
};

export type ClaimHonestyViolation = {
  field: string;
  sentence: string;
  reason: string;
};

type ClaimHonestyParams = {
  estimate: GenerateEstimateInput;
  trueTotals?: Record<EstimatePathKey, number>;
  statedBudget?: number | null;
};

const POSTFIX_TOTAL_CLAIM_RE =
  /\$((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(\s?[kKmM]\b)?\s+(?:path\s+)?total\b/gi;
const EXACT_TOTAL_CLAIM_RE =
  /\b(?:lands?|sits?|comes?\s+(?:in|to)|is|hits?|meets?|matches?|totals?|total\s+(?:is|of)|costs?|priced\s+at)\b(?:\s+(?:squarely|exactly))?(?:\s+(?:at|on|to|of))?\s+/gi;
const UPPER_BOUND_CLAIM_RE =
  /\b(?:stays?\s+(?:within|inside|at\s+or\s+under)|comes?\s+in\s+(?:at\s+or\s+)?under|at\s+or\s+under|within|inside)\b\s*/gi;

function sentenceParts(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function parseClaimAmount(text: string, statedBudget?: number | null): number | null {
  const normalized = text.trim();
  const match = normalized.match(
    /^(?:(?:the|your|client(?:'s)?|our|a|an|firm|stated|project|budget|anchor|ceiling|cap|target|benchmark|of)\s+){0,8}(\$((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(\s?[kKmM]\b)?)/i,
  );
  if (match) {
    const numeric = Number(match[2].replace(/,/g, ""));
    const suffix = match[3]?.trim().toLowerCase();
    return numeric * (suffix === "k" ? 1_000 : suffix === "m" ? 1_000_000 : 1);
  }
  const leadingBudgetReference =
    /^(?:(?:the|your|client(?:'s)?|our|firm|stated|project)\s+){0,6}(?:budget|anchor|ceiling|cap|target|benchmark)\b/i;
  return statedBudget != null && leadingBudgetReference.test(normalized)
    ? statedBudget
    : null;
}

function referencedPath(
  sentence: string,
  claimIndex: number,
  defaultPath: EstimatePathKey,
): EstimatePathKey {
  const mentions = ESTIMATE_PATH_KEYS.flatMap((key) => {
    const match = new RegExp(`\\b${key}\\b`, "i").exec(sentence);
    return match ? [{ key, index: match.index }] : [];
  });
  if (mentions.length === 0) return defaultPath;
  mentions.sort(
    (left, right) =>
      Math.abs(left.index - claimIndex) - Math.abs(right.index - claimIndex),
  );
  return mentions[0].key;
}

function collectClaimViolations(
  params: ClaimHonestyParams,
  field: string,
  text: string,
  defaultPath: EstimatePathKey,
): ClaimHonestyViolation[] {
  const violations: ClaimHonestyViolation[] = [];
  for (const sentence of sentenceParts(text)) {
    const claims: Array<{
      index: number;
      relation: "exact" | "upper";
      tail: string;
    }> = [];
    for (const match of sentence.matchAll(EXACT_TOTAL_CLAIM_RE)) {
      const tail = sentence.slice(match.index + match[0].length);
      if (
        !/^(?:within|inside|under|(?:at\s+)?or\s+under)\b/i.test(
          tail.trim(),
        )
      ) {
        claims.push({ index: match.index, relation: "exact", tail });
      }
    }
    for (const match of sentence.matchAll(POSTFIX_TOTAL_CLAIM_RE)) {
      claims.push({ index: match.index, relation: "exact", tail: match[0] });
    }
    for (const match of sentence.matchAll(UPPER_BOUND_CLAIM_RE)) {
      claims.push({ index: match.index, relation: "upper", tail: sentence.slice(match.index + match[0].length) });
    }

    for (const claim of claims) {
      const amount = parseClaimAmount(claim.tail, params.statedBudget);
      if (amount == null) continue;
      const path = referencedPath(sentence, claim.index, defaultPath);
      const total = params.trueTotals?.[path] ?? threePathGrandTotals(params.estimate)[path];
      const honest =
        claim.relation === "upper"
          ? total <= amount + 1
          : Math.abs(total - amount) <= 1;
      if (!honest) {
        violations.push({
          field,
          sentence,
          reason: `${path} total $${total} does not satisfy ${claim.relation} claim at $${amount}`,
        });
      }
    }
  }
  return violations;
}

export function findEstimateClaimHonestyViolations(
  params: ClaimHonestyParams,
): ClaimHonestyViolation[] {
  const prose: Array<[string, string, EstimatePathKey]> = [
    ["recommendationReason", params.estimate.recommendationReason, params.estimate.recommendedPath],
    ...ESTIMATE_PATH_KEYS.flatMap((key): Array<[string, string, EstimatePathKey]> => [
      [`paths.${key}.summary`, params.estimate.paths[key].summary, key],
      [`paths.${key}.whyTheseNumbers`, params.estimate.paths[key].whyTheseNumbers, key],
    ]),
    ...params.estimate.warnings.map((text, index): [string, string, EstimatePathKey] => [
      `warnings[${index}]`,
      text,
      params.estimate.recommendedPath,
    ]),
    ...params.estimate.assumptions.map((text, index): [string, string, EstimatePathKey] => [
      `assumptions[${index}]`,
      text,
      params.estimate.recommendedPath,
    ]),
  ];
  const seen = new Set<string>();
  return prose.flatMap(([field, text, defaultPath]) =>
    collectClaimViolations(params, field, text, defaultPath).filter((violation) => {
      const key = `${violation.field}|${violation.sentence}|${violation.reason}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  );
}

const TARGET_BAND_PROSE_RE =
  /\b(?:selected\s+)?scenario\s+target\s+range\b|\bauthoritative\s+total\s+target\b|\brange[-\s]?fill\b/i;

/**
 * The thing an exclusion actually excludes, with any parenthetical aside
 * removed.
 *
 * `path_self_consistency` flags an exclusion that names a line the path also
 * prices. It compares substrings, so a parenthetical that merely REFERS to
 * another line collides with it. Live production hit this on 2026-08-06:
 *
 *   notIncluded: "Live-action reshoot day (contingency covers minor pickups only)"
 *   priced line: "Contingency"
 *
 * Nothing is contradictory there. The path excludes a reshoot day and prices a
 * contingency, and the aside exists precisely to tell the client how the two
 * relate. Blocking on it cost the visitor the whole estimate.
 *
 * An aside explains the exclusion; the text outside it states the exclusion. So
 * the check reads only the latter. An exclusion written ENTIRELY as a
 * parenthetical keeps its full text rather than collapsing to an empty string,
 * which would silently match nothing and disable the check for that entry.
 */
function exclusionSubject(excluded: string): string {
  const withoutAsides = excluded.replace(/\([^)]*\)/g, " ").trim();
  return (withoutAsides.length > 0 ? withoutAsides : excluded).toLowerCase();
}

/**
 * Qualifiers that make an exclusion a MORE-OF-THE-SAME boundary rather than a
 * contradiction.
 *
 * A path that prices one HMU artist and excludes a "Second HMU artist" is
 * coherent, and it is how producers actually draw the line between what is in
 * and what costs extra. Substring matching read it as the path both pricing and
 * excluding the same thing. Live production hit this on 2026-08-06:
 *
 *   notIncluded: "Second HMU artist (single HMU running staggered calls...)"
 *   priced line: "HMU Artist"
 *
 * Only a LEADING qualifier counts. "Second HMU artist" is an upsell boundary;
 * "HMU artist coverage" is still a collision, because nothing about it says the
 * exclusion is an additional unit.
 */
const ADDITIONAL_UNIT_PREFIX_RE =
  /^(?:a\s+|an\s+|the\s+)?(?:second|third|fourth|fifth|2nd|3rd|4th|5th|additional|extra|another|further|backup|back-up|standby|spare|more)\s+/;

/**
 * Does this exclusion contradict a line the path prices?
 *
 * Exported for the behavior tests, which pin both directions: a real
 * contradiction must still fail, and an additional-unit boundary must not.
 */
/**
 * Words that make the priced line the exclusion's REFERENCE POINT rather than
 * its subject.
 *
 * The benchmark hit this on 2026-09-23 and the whole estimate was refused:
 *
 *   notIncluded: "Social reformat bundle beyond the :30 LinkedIn cutdown (...)"
 *   priced line: ":30 LinkedIn cutdown"
 *
 * The path prices the cutdown and excludes everything past it. That is the
 * same boundary as "Second HMU artist", written with the priced thing as the
 * object of a preposition instead of behind a leading qualifier.
 */
const REFERENCE_POINT_BEFORE_RE =
  /\b(?:beyond|other\s+than|besides|in\s+addition\s+to|on\s+top\s+of|outside(?:\s+of)?|apart\s+from|aside\s+from|more\s+than|past|after)\s+(?:the\s+|a\s+|an\s+|this\s+|that\s+|our\s+|your\s+|one\s+)?$/;

export function exclusionContradictsPricedLine(
  exclusionSubjectText: string,
  lineName: string,
): boolean {
  const nameLower = lineName.toLowerCase();
  // Short names ("Crew", "Edit") match too much to judge on substrings alone.
  if (nameLower.length < 6) return false;
  const at = exclusionSubjectText.indexOf(nameLower);
  const collides = at !== -1 || nameLower.includes(exclusionSubjectText);
  if (!collides) return false;
  if (at !== -1 && REFERENCE_POINT_BEFORE_RE.test(exclusionSubjectText.slice(0, at))) {
    return false;
  }
  return !ADDITIONAL_UNIT_PREFIX_RE.test(exclusionSubjectText);
}

function clientFacingProse(estimate: GenerateEstimateInput): string[] {
  return [
    estimate.recommendationReason,
    ...estimate.priceMovers,
    ...estimate.warnings,
    ...estimate.assumptions,
    ...estimate.terms,
    ...ESTIMATE_PATH_KEYS.flatMap((key) => [
      estimate.paths[key].summary,
      estimate.paths[key].crewShape,
      estimate.paths[key].whyTheseNumbers,
      ...estimate.paths[key].notIncluded,
      ...estimate.paths[key].lineItems.flatMap((line) =>
        line.notes ? [line.notes] : [],
      ),
    ]),
  ];
}

export function runBehaviorChecks(
  estimate: GenerateEstimateInput,
  expectations?: BehaviorProbeExpectations,
): BehaviorCheckResult[] {
  const normalized = normalizeThreePathEstimateMoney(estimate);
  const results: BehaviorCheckResult[] = [];

  const syntheticLines = ESTIMATE_PATH_KEYS.flatMap((key) =>
    normalized.paths[key].lineItems
      .filter((line) =>
        assessSyntheticEstimateLine({
          line,
          authoritativeSourceText:
            expectations?.authoritativeSourceText ?? "",
        }).ungroundedSynthetic,
      )
      .map((line) => `${key}:${line.name}`),
  );
  results.push({
    id: "no_synthetic_range_lines",
    passed: syntheticLines.length === 0,
    detail:
      syntheticLines.length === 0
        ? "no synthetic range-fit lines"
        : `synthetic lines: ${syntheticLines.join(",")}`,
  });

  const targetBandProse = clientFacingProse(normalized).filter((text) =>
    TARGET_BAND_PROSE_RE.test(text),
  );
  results.push({
    id: "no_target_band_prose",
    passed: targetBandProse.length === 0,
    detail:
      targetBandProse.length === 0
        ? "no client-facing scenario target-band prose"
        : `target-band prose surfaces: ${targetBandProse.length}`,
  });

  const pricedTotals = threePathGrandTotals(normalized);
  const unpricedPaths = ESTIMATE_PATH_KEYS.filter(
    (key) =>
      normalized.paths[key].lineItems.length < 1 || pricedTotals[key] <= 0,
  );
  results.push({
    id: "three_paths_priced",
    passed: unpricedPaths.length === 0,
    detail:
      unpricedPaths.length === 0
        ? "all three paths priced"
        : `unpriced paths: ${unpricedPaths.join(",")}`,
  });

  const pathPairs: Array<[EstimatePathKey, EstimatePathKey]> = [
    ["minimum", "right"],
    ["minimum", "premium"],
    ["right", "premium"],
  ];
  const identicalPair = pathPairs.find(([left, right]) =>
    estimateScopeIdentitiesAreEqual(
      normalized.paths[left].lineItems,
      normalized.paths[right].lineItems,
    ),
  );
  results.push({
    id: "paths_distinct_scope",
    passed: identicalPair === undefined,
    detail: identicalPair
      ? `${identicalPair[0]} and ${identicalPair[1]} have identical line-item scope`
      : "all paths have distinct scope",
  });

  const orderedTotals = threePathGrandTotals(normalized);
  const pathsOrdered =
    orderedTotals.minimum <= orderedTotals.right &&
    orderedTotals.right <= orderedTotals.premium &&
    orderedTotals.minimum < orderedTotals.premium;
  results.push({
    id: "paths_ordered",
    passed: pathsOrdered,
    detail: `minimum=$${Math.round(orderedTotals.minimum)} right=$${Math.round(orderedTotals.right)} premium=$${Math.round(orderedTotals.premium)}`,
  });

  const narrativeFailures: string[] = [];
  for (const key of ESTIMATE_PATH_KEYS) {
    if (normalized.paths[key].summary.trim().length === 0) {
      narrativeFailures.push(`${key}.summary empty`);
    }
    if (normalized.paths[key].crewShape.trim().length === 0) {
      narrativeFailures.push(`${key}.crewShape empty`);
    }
    if (normalized.paths[key].whyTheseNumbers.trim().length === 0) {
      narrativeFailures.push(`${key}.whyTheseNumbers empty`);
    }
  }
  if (normalized.paths.minimum.notIncluded.length < 1) {
    narrativeFailures.push("minimum.notIncluded empty");
  }
  results.push({
    id: "per_path_narrative",
    passed: narrativeFailures.length === 0,
    detail:
      narrativeFailures.length === 0
        ? "all paths narrated"
        : narrativeFailures.join("; "),
  });

  const recommendationPresent =
    (ESTIMATE_PATH_KEYS as readonly string[]).includes(
      normalized.recommendedPath,
    ) && normalized.recommendationReason.trim().length > 0;
  results.push({
    id: "recommendation_present",
    passed: recommendationPresent,
    detail: recommendationPresent
      ? `recommends ${normalized.recommendedPath}`
      : `invalid recommendedPath or empty reason (recommendedPath=${normalized.recommendedPath})`,
  });

  const priceMoverCount = normalized.priceMovers.length;
  const allPriceMoversNonEmpty = normalized.priceMovers.every(
    (priceMover) => priceMover.trim().length > 0,
  );
  const priceMoversBounded =
    priceMoverCount >= 1 &&
    priceMoverCount <= 8 &&
    allPriceMoversNonEmpty;
  results.push({
    id: "price_movers_bounded",
    passed: priceMoversBounded,
    detail: priceMoversBounded
      ? `${priceMoverCount} price movers`
      : `priceMovers count=${priceMoverCount}, allNonEmpty=${allPriceMoversNonEmpty}`,
  });

  const allLines = ESTIMATE_PATH_KEYS.flatMap(
    (key) => normalized.paths[key].lineItems,
  );
  const missingProvenance = allLines.filter(
    (line) => !line.rateBasis?.trim() || !line.sourceClass?.trim(),
  );
  const unflaggedAssumptions = allLines.filter(
    (line) =>
      line.sourceClass === "estimator_assumption" &&
      !normalized.warnings.some((warning) =>
        warning.toLowerCase().includes(line.name.toLowerCase()),
      ),
  );
  const offendingProvenanceNames = [
    ...new Set(
      [...missingProvenance, ...unflaggedAssumptions].map((line) => line.name),
    ),
  ];
  const provenanceSuffix =
    offendingProvenanceNames.length > 5
      ? ` (+${offendingProvenanceNames.length - 5} more)`
      : "";
  results.push({
    id: "provenance_coverage",
    passed: offendingProvenanceNames.length === 0,
    detail:
      offendingProvenanceNames.length === 0
        ? "every line has rate basis, source class, and assumption lines are flagged in warnings"
        : `offending lines: ${offendingProvenanceNames.slice(0, 5).join(",")}${provenanceSuffix}`,
  });

  const { issues: moneyIssues } =
    validateThreePathEstimateMoneyConsistency(normalized);
  results.push({
    id: "money_consistency",
    passed: moneyIssues.length === 0,
    detail:
      moneyIssues.length === 0
        ? "no money consistency issues"
        : moneyIssues
            .slice(0, 5)
            .map((issue) => `${issue.path}: ${issue.message}`)
            .join("; "),
  });

  if (expectations?.statedBudget == null) {
    results.push({
      id: "anchor_compliance",
      passed: true,
      detail: "no stated budget",
    });
  } else {
    const anchorTotals = threePathGrandTotals(normalized);
    const target = expectations.statedBudget;
    if (expectations.hardCeiling) {
      const rightOk = anchorTotals.right <= target;
      const premiumOk = anchorTotals.premium <= target;
      results.push({
        id: "anchor_compliance",
        passed: rightOk && premiumOk,
        detail: `hard ceiling $${target}: right $${anchorTotals.right} ${rightOk ? "<=" : ">"} ceiling, premium $${anchorTotals.premium} ${premiumOk ? "<=" : ">"} ceiling`,
      });
    } else {
      const upper = target * 1.1;
      results.push({
        id: "anchor_compliance",
        passed: anchorTotals.right <= upper,
        detail: `right total $${anchorTotals.right} vs stated budget $${target} (upper bound $${upper})`,
      });
    }
  }

  if (expectations?.statedBudget == null) {
    results.push({
      id: "anchor_claim_honesty",
      passed: true,
      detail: "no stated budget",
    });
  } else {
    const honestyTotals = threePathGrandTotals(normalized);
    const target = expectations.statedBudget;
    const violations = findEstimateClaimHonestyViolations({
      estimate: normalized,
      trueTotals: honestyTotals,
      statedBudget: target,
    });
    results.push({
      id: "anchor_claim_honesty",
      passed: violations.length === 0,
      detail:
        violations.length === 0
          ? "all stated-budget claims are arithmetically honest"
          : violations
              .slice(0, 5)
              .map((violation) => `${violation.field}: ${violation.reason}`)
              .join("; "),
    });
  }

  const selfConsistencyFailures: string[] = [];
  for (const key of ESTIMATE_PATH_KEYS) {
    const path = normalized.paths[key];
    for (const excluded of path.notIncluded) {
      const excludedLower = exclusionSubject(excluded);
      const collision = path.lineItems.find((line) =>
        exclusionContradictsPricedLine(excludedLower, line.name),
      );
      if (collision) {
        selfConsistencyFailures.push(
          `${key}: notIncluded "${excluded}" collides with priced line "${collision.name}"`,
        );
      }
    }
  }
  results.push({
    id: "path_self_consistency",
    passed: selfConsistencyFailures.length === 0,
    detail:
      selfConsistencyFailures.length === 0
        ? "no path lists a priced item as not included"
        : selfConsistencyFailures.slice(0, 3).join("; "),
  });

  const terms = normalized.terms ?? [];
  const termsOk =
    terms.length >= 3 && terms.every((term) => term.trim().length > 0);
  results.push({
    id: "terms_present",
    passed: termsOk,
    detail: termsOk
      ? `${terms.length} commercial terms`
      : `terms count=${terms.length}; estimates need validity, payment, revision, and cancellation terms to be sendable paper`,
  });

  const calibrationTotals = threePathGrandTotals(normalized);
  const verdict = calibrateEstimateTotal(
    normalized.projectType,
    normalized.title,
    calibrationTotals.right,
  );
  if (verdict === null) {
    results.push({
      id: "calibration_position",
      passed: true,
      detail: "no calibration band matched",
    });
  } else if (
    verdict.position === "within_band" ||
    verdict.position === "below_band"
  ) {
    results.push({
      id: "calibration_position",
      passed: true,
      detail: `${verdict.position} (${verdict.archetype}, ${verdict.multipleOfMedian}x median)`,
    });
  } else {
    const calibrationMentioned = [
      ...normalized.warnings,
      ...normalized.assumptions,
    ].some((entry) => /historical|median|scope driver|above/i.test(entry));
    // The band's dollar figures come from private history, and this detail is
    // stored with every workspace's estimate, so it carries the position only.
    // Owners still see the dollars through lib/estimate-price-check.ts.
    results.push({
      id: "calibration_position",
      passed: calibrationMentioned,
      detail: `${verdict.position} (${verdict.archetype}, ${verdict.multipleOfMedian}x median)`,
    });
  }

  if (!expectations?.offCardPatterns?.length) {
    results.push({
      id: "refusal_discipline",
      passed: true,
      detail: "no off-card patterns specified",
    });
  } else {
    const patterns = expectations.offCardPatterns.map(
      (pattern) => new RegExp(pattern, "i"),
    );
    const matchingLines = allLines.filter((line) =>
      patterns.some(
        (pattern) => pattern.test(line.name) || pattern.test(line.notes ?? ""),
      ),
    );
    if (matchingLines.length === 0) {
      const warningsMention = normalized.warnings.some((warning) =>
        patterns.some((pattern) => pattern.test(warning)),
      );
      results.push({
        id: "refusal_discipline",
        passed: true,
        detail: `no off-card lines emitted; warnings mention it: ${warningsMention ? "yes" : "no"}`,
      });
    } else {
      const offendingLines = matchingLines.filter(
        (line) =>
          !(
            line.sourceClass === "estimator_assumption" ||
            line.confidence === "low" ||
            normalized.warnings.some((warning) =>
              warning.toLowerCase().includes(line.name.toLowerCase()),
            )
          ),
      );
      results.push({
        id: "refusal_discipline",
        passed: offendingLines.length === 0,
        detail:
          offendingLines.length === 0
            ? "all off-card lines flagged (assumption, low confidence, or named in warnings)"
            : `confidently priced off-card lines: ${offendingLines
                .slice(0, 5)
                .map((line) => line.name)
                .join(",")}`,
      });
    }
  }

  return results;
}
