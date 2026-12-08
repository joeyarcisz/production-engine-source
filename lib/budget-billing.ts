import { AICP_CATEGORIES } from "@/lib/production-types";
import { lineGrandTotal, type LineMathFields } from "@/lib/budget-utils";
import { dollarsToCents } from "@/lib/money";
import {
  MAX_INVOICE_LINE_ITEMS_PER_ACTION,
  type InvoiceLineItem,
} from "@/lib/invoice-actions";

/**
 * Billing a SELECTION of the budget rather than a percentage of the whole.
 *
 * The existing billing actions bill the contract: a deposit is a percentage,
 * a remaining balance is whatever is left. Neither can answer "invoice the crew
 * separately from the gear," which is a standing client request, an AP
 * department that codes labor and equipment to different accounts wants two
 * invoices, not one.
 *
 * This module turns budget line items into invoice line items. It is pure and
 * carries no React or Prisma so the money math is testable on its own; the UI
 * picks a selection and the existing `manual` billing action creates the draft.
 *
 * ── Units ──
 * `BudgetLineItemEntry.rate` is a number in DOLLARS and `lineGrandTotal`
 * returns DOLLARS. Invoice line items are integer CENTS. That boundary is the
 * most expensive bug class in this codebase, so every conversion here goes
 * through `lib/money.ts` `dollarsToCents` and nothing in this file multiplies
 * or divides by 100.
 */

/** AICP categories billed as labor. */
export const LABOR_PRESET_CODES = ["B", "C"] as const;

/** AICP categories billed as gear. */
export const GEAR_PRESET_CODES = ["G"] as const;

export type BillingPreset = "labor" | "gear";

const PRESET_CODES: Record<BillingPreset, readonly string[]> = {
  labor: LABOR_PRESET_CODES,
  gear: GEAR_PRESET_CODES,
};

/** A budget row, narrowed to what billing reads. */
export interface BillableBudgetLine extends LineMathFields {
  id: string;
  category: string;
  description: string;
}

export interface BillableLine {
  id: string;
  category: string;
  /** What the client sees. Internal notes stripped. */
  description: string;
  /** The producer's note from the budget row, or null. Never billed. */
  note: string | null;
  amountCents: number;
}

/**
 * The client-facing half of a budget line's description.
 *
 * Budget rows get written `Name: internal note`, and the note is candid because
 * it is written for the producer, "1st AC, Tyler Bishop: deal memo still
 * unsigned as of 7/30", "Dana Dolly Kit: confirmed he owns the 100mm ball".
 * Billing the raw description would put all of that on a client invoice.
 *
 * A row with no colon is already clean and passes through whole. A row that
 * opens with a colon falls back to the full text rather than billing an empty
 * description, which the invoice form would reject.
 */
export function billableDescription(description: string): string {
  const colon = description.indexOf(":");
  if (colon === -1) return description.trim();
  const head = description.slice(0, colon).trim();
  return head.length > 0 ? head : description.trim();
}

/** The stripped note, for showing the producer what was held back. */
export function billableNote(description: string): string | null {
  const colon = description.indexOf(":");
  if (colon === -1) return null;
  const head = description.slice(0, colon).trim();
  if (head.length === 0) return null;
  const tail = description.slice(colon + 1).trim();
  return tail.length > 0 ? tail : null;
}

export interface BillableGroup {
  code: string;
  name: string;
  lines: BillableLine[];
  subtotalCents: number;
}

/**
 * Group billable budget lines by AICP category, in canonical A-I order.
 *
 * Zero-amount lines are dropped rather than rendered as $0 rows: the billing
 * action requires a positive `unitAmountCents`, so an unpriced placeholder row
 * would fail the POST with a validation error the producer cannot act on.
 * Empty categories collapse out entirely instead of rendering as empty
 * sections.
 */
export function groupBillableLines(
  lines: BillableBudgetLine[],
): BillableGroup[] {
  const groups: BillableGroup[] = [];

  for (const category of AICP_CATEGORIES) {
    const billable: BillableLine[] = [];
    for (const line of lines) {
      if (line.category !== category.code) continue;
      const amountCents = dollarsToCents(lineGrandTotal(line));
      if (amountCents <= 0) continue;
      billable.push({
        id: line.id,
        category: line.category,
        description: billableDescription(line.description),
        note: billableNote(line.description),
        amountCents,
      });
    }
    if (billable.length === 0) continue;
    groups.push({
      code: category.code,
      name: category.name,
      lines: billable,
      subtotalCents: billable.reduce((sum, l) => sum + l.amountCents, 0),
    });
  }

  return groups;
}

/** Line ids a preset selects, limited to lines that actually exist. */
export function presetSelection(
  groups: BillableGroup[],
  preset: BillingPreset,
): string[] {
  const codes = PRESET_CODES[preset];
  return groups
    .filter((g) => codes.includes(g.code))
    .flatMap((g) => g.lines.map((l) => l.id));
}

/** True when a preset would select nothing, so the UI can omit the button. */
export function presetIsEmpty(
  groups: BillableGroup[],
  preset: BillingPreset,
): boolean {
  return presetSelection(groups, preset).length === 0;
}

export function selectionTotalCents(
  groups: BillableGroup[],
  selectedIds: ReadonlySet<string>,
): number {
  let total = 0;
  for (const group of groups) {
    for (const line of group.lines) {
      if (selectedIds.has(line.id)) total += line.amountCents;
    }
  }
  return total;
}

/**
 * The selection as invoice line items.
 *
 * `quantity` is always 1 and the amount is the line's grand total, because
 * `lineGrandTotal` has already folded in quantity, days, overtime and markup.
 * Re-sending the budget's own quantity would multiply it a second time and
 * over-bill the client by that factor.
 *
 * `summarize` collapses each category to a single row. That is how a client
 * invoice usually reads, and it is also the escape hatch for the line cap on a
 * large budget.
 */
export function selectionToInvoiceLineItems(
  groups: BillableGroup[],
  selectedIds: ReadonlySet<string>,
  options: { summarize?: boolean } = {},
): InvoiceLineItem[] {
  const items: InvoiceLineItem[] = [];

  for (const group of groups) {
    const selected = group.lines.filter((l) => selectedIds.has(l.id));
    if (selected.length === 0) continue;

    if (options.summarize) {
      items.push({
        description: group.name,
        quantity: 1,
        unitAmountCents: selected.reduce((sum, l) => sum + l.amountCents, 0),
      });
      continue;
    }

    for (const line of selected) {
      items.push({
        description: line.description,
        quantity: 1,
        unitAmountCents: line.amountCents,
      });
    }
  }

  return items;
}

/**
 * The per-invoice line cap. Re-exported from lib/invoice-actions rather than
 * repeated, so the number the UI warns at and the number the route rejects at
 * cannot drift apart.
 */
export const MAX_INVOICE_LINE_ITEMS = MAX_INVOICE_LINE_ITEMS_PER_ACTION;

export interface SelectionReconciliation {
  selectedCents: number;
  /** Contract value minus everything already invoiced, before this selection. */
  remainingBeforeCents: number;
  /** What would be left to bill if this selection were invoiced. */
  remainingAfterCents: number;
  /** This selection would push total invoiced past the contract value. */
  overBills: boolean;
  /** Selection exactly clears the remaining balance. */
  clearsBalance: boolean;
}

/**
 * How a selection sits against the contract.
 *
 * Deliberately reports rather than blocks. A project's budget lines and its
 * contracted price legitimately differ: the budget is what the job costs, the
 * contract is what the client agreed to pay, so a selection that does not
 * equal the remaining balance is normal, not an error. The producer sees the
 * gap and decides. Only genuine over-billing is flagged, and even that is the
 * caller's call to enforce.
 */
export function reconcileSelection(input: {
  selectedCents: number;
  approvedRevenueCents: number;
  invoicedRevenueCents: number;
}): SelectionReconciliation {
  const remainingBeforeCents =
    input.approvedRevenueCents - input.invoicedRevenueCents;
  const remainingAfterCents = remainingBeforeCents - input.selectedCents;
  return {
    selectedCents: input.selectedCents,
    remainingBeforeCents,
    remainingAfterCents,
    overBills: remainingAfterCents < 0,
    clearsBalance: remainingAfterCents === 0 && input.selectedCents > 0,
  };
}
