import { AICP_CATEGORIES } from "@/lib/production-types";
import { lineGrandTotalCents } from "@/lib/budget-utils";

/**
 * Client-safe projection of a project budget, for the public /budget/[token]
 * share link.
 *
 * WHY THIS EXISTS: a producer needs to send the current cost stack to a
 * collaborator, often a client-side producer, without minting a throwaway
 * estimate first. An AICP budget is normally circulated that way, so the cost
 * detail is fine to share. The workspace's profit position is not.
 *
 * WHAT IS DELIBERATELY OMITTED, and must stay omitted:
 *   - the deal fields: contractedBaseCents, internalBudgetCents, agencyFeeBps,
 *     agencyFeeCents, marginTargetBps, billingTermsJson
 *   - margin of any kind, and actuals, variance, committed, and cash, which
 *     are the internal delivery position
 *   - payroll burden (burdenAmount / loadedGrandTotal), which is a cost to the
 *     workspace and not a cost to the reader
 *   - per-line unitRateCents and markupBps, which expose the pre-markup cost
 *     basis. Lines carry only the billed amount; an effective rate derived
 *     from amount / (quantity x days) already includes markup, which is what
 *     the reader is entitled to see.
 *   - per-line notes and sourceProjectCrewId, which are internal
 *   - per-category pre-markup estimated totals, and actuals
 *
 * This is built by naming every field, never by spreading a row. The budget
 * API's own lineWire() spreads (`{ ...row, rate: row.unitRateCents / 100 }`),
 * which is correct for an authenticated payload and would leak the entire
 * cost basis here.
 *
 * UNITS: integer cents throughout, read straight off the persisted columns.
 * The dollar-shaped BudgetSummary path is for authenticated surfaces; this
 * one never converts, so there is no second place for a rounding difference
 * to appear. The stack is composed in the same order budgetSummary uses, so
 * the number a client sees is the number the producer sees.
 *
 * tests/platform/budget-share-leak.test.ts builds a budget carrying a
 * recognisable value in every sensitive field and fails if any of them
 * survives serialization. Add a field here and that test is the gate.
 */

export interface SharedBudgetLine {
  id: string;
  description: string;
  quantity: number;
  days: number;
  rateType: string;
  /** Integer cents. Billed amount: estimate + overtime + markup. */
  amountCents: number;
}

export interface SharedBudgetCategory {
  code: string;
  name: string;
  /** "ATL" or "BTL", the standard AICP split. */
  lineType: string;
  itemCount: number;
  /** Integer cents. Sum of the category's billed line amounts. */
  amountCents: number;
  lines: SharedBudgetLine[];
}

export interface SharedBudgetView {
  projectTitle: string;
  /** ISO string, so the reader knows how fresh the figure is. */
  updatedAt: string;
  /** Only categories carrying lines. Empty AICP codes are dropped rather than rendered as $0 rows. */
  categories: SharedBudgetCategory[];
  atlSubtotalCents: number;
  btlSubtotalCents: number;
  subtotalCents: number;
  insuranceCents: number;
  contingencyCents: number;
  productionFeeCents: number;
  /** Integer cents. subtotal + insurance + contingency + production fee. The bottom line of the cost stack. */
  totalCents: number;
}

/** The persisted columns this projection is allowed to read. */
export interface ShareableBudgetLine {
  id: string;
  category: string;
  description: string;
  rateType: string;
  unitRateCents: number;
  quantity: number | { toString(): string };
  days: number | { toString(): string };
  overtimeRateCents: number;
  overtimeHours: number | { toString(): string };
  markupBps: number;
  sortOrder: number;
}

export interface ShareableBudget {
  updatedAt: Date | string;
  contingencyBps: number;
  insuranceBps: number;
  productionFeeBps: number;
  lineItems: ShareableBudgetLine[];
}

function applyBps(baseCents: number, bps: number): number {
  return Math.round((baseCents * bps) / 10_000);
}

export function buildSharedBudgetView({
  projectTitle,
  budget,
}: {
  projectTitle: string;
  budget: ShareableBudget;
}): SharedBudgetView {
  const categories: SharedBudgetCategory[] = [];
  let atlSubtotalCents = 0;
  let btlSubtotalCents = 0;

  for (const category of AICP_CATEGORIES) {
    const lines = budget.lineItems
      .filter((item) => item.category === category.code)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => ({
        id: item.id,
        description: item.description,
        quantity: Number(item.quantity),
        days: Number(item.days),
        rateType: item.rateType,
        amountCents: lineGrandTotalCents(item),
      }));

    if (lines.length === 0) continue;

    const amountCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    if (category.lineType === "ATL") atlSubtotalCents += amountCents;
    else btlSubtotalCents += amountCents;

    categories.push({
      code: category.code,
      name: category.name,
      lineType: category.lineType,
      itemCount: lines.length,
      amountCents,
      lines,
    });
  }

  const subtotalCents = atlSubtotalCents + btlSubtotalCents;
  const insuranceCents = applyBps(subtotalCents, budget.insuranceBps);
  const contingencyCents = applyBps(subtotalCents, budget.contingencyBps);
  const productionFeeCents = applyBps(subtotalCents, budget.productionFeeBps);

  return {
    projectTitle,
    updatedAt:
      typeof budget.updatedAt === "string"
        ? budget.updatedAt
        : budget.updatedAt.toISOString(),
    categories,
    atlSubtotalCents,
    btlSubtotalCents,
    subtotalCents,
    insuranceCents,
    contingencyCents,
    productionFeeCents,
    totalCents:
      subtotalCents + insuranceCents + contingencyCents + productionFeeCents,
  };
}
