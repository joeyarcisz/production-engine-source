/**
 * Saturation budget -> PE production budget lines. Pure, so every rule below
 * is unit tested without a database or the network.
 *
 * Saturation's budget is a tree. Account rows roll up their children and
 * subtotal rows repeat sums that are already on other rows, so copying every
 * row would count the same dollars two or three times. Only LEAF rows carry
 * their own money, so only leaves come across, and banners (headings with no
 * money) never do.
 *
 * Each leaf lands as a FLAT line worth exactly Saturation's computed amount for
 * the estimate phase, fringes and overtime included. PE's line math is
 * unitRateCents x quantity x days, so quantity and days are 1. Rate, quantity
 * and fringe detail stay in Saturation; the dollars are what must match.
 *
 * Every budget surface (the Budget tab, budgetSummary, burn rate, billing)
 * rolls up ONLY the AICP codes A-I, so a line filed under Saturation's own
 * account name would vanish from every total. Each line gets an AICP code
 * from its top-level account name, then from its own name, by the same
 * keyword map the spreadsheet import uses. Anything still unmatched goes to
 * I (Insurance / Fees / Other), so its dollars keep counting, and the count
 * of those lines is returned so the producer is told to re-file them.
 *
 * The caller compares the imported total with Saturation's own budget total
 * and shows any difference, so a tree shape this rule gets wrong is visible
 * instead of silent.
 */

import {
  saturationCents,
  type SaturationBudgetLine,
  type SaturationPhase,
} from "@/lib/saturation/client";
import { mapSectionToAicp } from "@/lib/budget-import-file";
import type { BudgetLineCategoryCode } from "@/lib/production-types";

export const SATURATION_CURRENCY = "USD";
/** Where a line lands when no keyword places it: AICP "Insurance / Fees / Other". */
export const SATURATION_FALLBACK_CATEGORY: BudgetLineCategoryCode = "I";

export type MappedBudgetLine = {
  /** The Saturation budget line this came from. */
  sourceId: string;
  category: BudgetLineCategoryCode;
  description: string;
  unitRateCents: number;
  actualCents: number | null;
  notes: string | null;
  sortOrder: number;
};

export type SaturationBudgetMapping = {
  lines: MappedBudgetLine[];
  estimateTotalCents: number;
  actualTotalCents: number | null;
  /** Leaf rows skipped because both their estimate and actual are zero. */
  skippedEmpty: number;
  /** Imported lines no keyword placed, filed under the fallback category. */
  uncategorized: number;
  estimatePhaseId: string;
  actualPhaseId: string | null;
};

export class SaturationMappingError extends Error {}

const NO_MONEY_TYPES = new Set<SaturationBudgetLine["type"]>(["subtotal", "banner"]);
/**
 * Computed rows (credits, markups, fringes) are fees and adjustments, not
 * spend in a department, so they file under I directly. The keyword map
 * matches substrings, so "Tax credit" would otherwise read as "EDIT" and land
 * in Post-Production.
 */
const FEE_TYPES = new Set<SaturationBudgetLine["type"]>(["credit", "markup", "fringe"]);

function firstPhase(phases: SaturationPhase[], type: SaturationPhase["type"]) {
  const matches = phases
    .filter((phase) => phase.type === type)
    .sort((a, b) => Number(a.isHidden) - Number(b.isHidden) || a.sort - b.sort);
  return matches[0] ?? null;
}

function accountLabel(line: SaturationBudgetLine) {
  return [line.accountId?.trim(), line.description.trim()].filter(Boolean).join(" ");
}

export function mapSaturationBudget(
  lines: SaturationBudgetLine[],
  phases: SaturationPhase[],
): SaturationBudgetMapping {
  const estimatePhase = firstPhase(phases, "estimate");
  if (!estimatePhase) {
    throw new SaturationMappingError("This Saturation project has no estimate phase to import.");
  }
  const actualPhase = firstPhase(phases, "actual");

  const byId = new Map(lines.map((line) => [line.id, line]));
  const hasChildren = new Set(
    lines.map((line) => line.parentId).filter((id): id is string => Boolean(id)),
  );

  function rootOf(line: SaturationBudgetLine) {
    let current = line;
    const seen = new Set<string>();
    while (current.parentId && byId.has(current.parentId) && !seen.has(current.id)) {
      seen.add(current.id);
      current = byId.get(current.parentId)!;
    }
    return current;
  }

  // Walk the tree in display order so the imported sheet reads like Saturation's.
  const ordered: SaturationBudgetLine[] = [];
  const childrenOf = new Map<string | null, SaturationBudgetLine[]>();
  for (const line of lines) {
    const key = line.parentId && byId.has(line.parentId) ? line.parentId : null;
    childrenOf.set(key, [...(childrenOf.get(key) ?? []), line]);
  }
  const visit = (parentId: string | null) => {
    for (const child of (childrenOf.get(parentId) ?? []).sort((a, b) => a.sort - b.sort)) {
      ordered.push(child);
      visit(child.id);
    }
  };
  visit(null);

  const mapped: MappedBudgetLine[] = [];
  let skippedEmpty = 0;
  let uncategorized = 0;
  let estimateTotalCents = 0;
  let actualTotalCents = 0;

  for (const line of ordered) {
    if (hasChildren.has(line.id) || NO_MONEY_TYPES.has(line.type)) continue;

    const estimate = line.phaseTotals?.[estimatePhase.id];
    const actual = actualPhase ? line.phaseTotals?.[actualPhase.id] : undefined;
    for (const value of [estimate, actual]) {
      if (value && value.currency !== SATURATION_CURRENCY) {
        throw new SaturationMappingError(
          `This budget is in ${value.currency}. Production Engine imports USD budgets only.`,
        );
      }
    }

    const estimateCents = saturationCents(estimate?.amount);
    const actualCents = actualPhase ? saturationCents(actual?.amount) : null;
    if (estimateCents === 0 && !actualCents) {
      skippedEmpty += 1;
      continue;
    }

    const root = rootOf(line);
    const account = line.path?.trim() || line.accountId?.trim() || null;
    const fee = FEE_TYPES.has(line.type);
    const matched = fee
      ? SATURATION_FALLBACK_CATEGORY
      : mapSectionToAicp(root.description) || mapSectionToAicp(line.description);
    if (!matched) uncategorized += 1;
    const accountNote = account
      ? `Saturation account ${account}${root.id !== line.id ? ` (${accountLabel(root)})` : ""}`
      : root.id !== line.id ? `Saturation account ${accountLabel(root)}` : null;
    mapped.push({
      sourceId: line.id,
      category: matched || SATURATION_FALLBACK_CATEGORY,
      description: line.description.trim() || accountLabel(line) || "Untitled line",
      unitRateCents: estimateCents,
      actualCents,
      notes: [line.notes?.trim(), accountNote]
        .filter(Boolean)
        .join("\n") || null,
      sortOrder: mapped.length,
    });
    estimateTotalCents += estimateCents;
    actualTotalCents += actualCents ?? 0;
  }

  return {
    lines: mapped,
    estimateTotalCents,
    actualTotalCents: actualPhase ? actualTotalCents : null,
    skippedEmpty,
    uncategorized,
    estimatePhaseId: estimatePhase.id,
    actualPhaseId: actualPhase?.id ?? null,
  };
}
