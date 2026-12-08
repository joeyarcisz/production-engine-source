import type { ProjectFinancials } from "./project-financials";
import type { AllocatedBillingMilestone } from "./billing-schedule";
import { lineGrandTotalCents } from "./budget-utils";

/**
 * Project-connected invoice creation. Each action builds the line items
 * for a specific billing intent (deposit, remaining balance, change order,
 * reimbursement), pre-filled from the canonical project financial state.
 *
 * Hard rule: no primary billing action starts from a blank invoice form.
 * Manual creation is a fallback only, not a primary action.
 *
 * These are pure functions. They take a ProjectFinancials snapshot and any
 * action-specific input, and return line-item rows ready to hand to the
 * existing ClientInvoice POST flow. They never read or write the database.
 */

export type BillingAction =
  | "deposit"
  | "remaining_balance"
  | "change_order"
  | "reimbursement"
  | "manual";

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitAmountCents: number;
}

/**
 * Per-invoice line cap for an action-built invoice. Bounds the request body and
 * keeps a 400-line budget from becoming a 400-line client invoice; the split
 * selector offers "one line per category" as the way past it.
 */
export const MAX_INVOICE_LINE_ITEMS_PER_ACTION = 50;

export interface ActionBuildResult {
  lineItems: InvoiceLineItem[];
  memo: string | null;
}

export type ScheduleBudgetLine = {
  description: string;
  unitRateCents: number;
  quantity: number | { toString(): string };
  days: number | { toString(): string };
  overtimeRateCents: number;
  overtimeHours: number | { toString(): string };
  markupBps: number;
  taxable: boolean;
};

export type ScheduleInvoiceLineItem = InvoiceLineItem & { taxable: boolean };

/**
 * Spread one milestone subtotal across the accepted baseline lines. The final
 * line receives the remainder, preserving both exact subtotal cents and each
 * line's taxable flag.
 */
export function buildScheduleMilestoneLineItems(
  milestone: AllocatedBillingMilestone,
  budgetLines: readonly ScheduleBudgetLine[],
): ScheduleInvoiceLineItem[] {
  const positiveLines = budgetLines
    .map((line) => ({ line, weight: lineGrandTotalCents(line) }))
    .filter((row) => row.weight > 0);
  const totalWeight = positiveLines.reduce((sum, row) => sum + row.weight, 0);
  if (totalWeight <= 0) {
    return [
      {
        description: milestone.label,
        quantity: 1,
        unitAmountCents: milestone.amountCents,
        taxable: false,
      },
    ];
  }
  let allocated = 0;
  return positiveLines.map(({ line, weight }, index) => {
    const unitAmountCents =
      index === positiveLines.length - 1
        ? milestone.amountCents - allocated
        : Math.floor((milestone.amountCents * weight) / totalWeight);
    allocated += unitAmountCents;
    return {
      description: `${milestone.label}: ${line.description}`,
      quantity: 1,
      unitAmountCents,
      taxable: line.taxable,
    };
  });
}

export class BillingActionError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "BillingActionError";
  }
}

/**
 * Bill a deposit, default 50% of the approved project value. Percentage is
 * clamped to (0, 100]. Throws if the project has no contracted value yet.
 */
export function buildDepositLineItems(
  financials: ProjectFinancials,
  percentage: number = 50,
): ActionBuildResult {
  if (financials.approvedRevenueCents <= 0) {
    throw new BillingActionError(
      "no_contract",
      "Project has no approved contract value. Set contractedBaseCents on ProjectBudget first.",
    );
  }
  if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100) {
    throw new BillingActionError(
      "bad_percentage",
      "Deposit percentage must be between 0 and 100 (exclusive of 0).",
    );
  }

  const cents = Math.round(
    (financials.approvedRevenueCents * percentage) / 100,
  );
  const wholePercent = Number.isInteger(percentage)
    ? `${percentage}%`
    : `${percentage.toFixed(1)}%`;

  return {
    lineItems: [
      {
        description: `Deposit (${wholePercent} of approved project value)`,
        quantity: 1,
        unitAmountCents: cents,
      },
    ],
    memo: null,
  };
}

/**
 * Operational state of an approved change order with respect to billing.
 * Eligibility is DERIVED from the linked invoice's current state, not from
 * the existence of the linkage. The linkage is a historical pointer; the
 * invoice's status is the source of truth.
 *
 * State table:
 *   Linked invoice state    CO billing state
 *   none (NULL or deleted)  unbilled
 *   draft / sent / overdue  attached
 *   paid                    recovered
 *   void                    unbilled (recovery-eligible)
 *
 * This survives every invoice lifecycle transition (void, delete, revert,
 * permanent-failure) without explicit cleanup hooks, and prevents the
 * orphaned-CO and false-recovered classes of margin leakage.
 */
export type ChangeOrderBillingState = "unbilled" | "attached" | "recovered";

export function getChangeOrderBillingState(input: {
  invoicedClientInvoiceId: string | null;
  invoicedClientInvoice?: { status: string } | null;
}): ChangeOrderBillingState {
  if (!input.invoicedClientInvoiceId) return "unbilled";
  if (!input.invoicedClientInvoice) return "attached";
  switch (input.invoicedClientInvoice.status) {
    case "void":
      return "unbilled";
    case "paid":
      return "recovered";
    default:
      return "attached";
  }
}

/**
 * Shape of a CO row that can be billed. The route layer enforces eligibility
 * (linkage state vs invoice state) via the WHERE clause; this builder only
 * validates structural soundness (approved status, positive delta).
 */
export interface BillableChangeOrder {
  id: string;
  number: string;
  title: string;
  status: string;
  clientPriceDeltaCents: number | null;
  summary?: string | null;
  approvedAt?: Date | null;
}

/**
 * Build line items for billing an approved change order. The builder is pure
 * and does not check linkage; the from-action route handles eligibility
 * atomically in the transaction's WHERE clause so void-recovery (stale
 * linkage to a voided invoice) flows through cleanly.
 */
export function buildChangeOrderLineItems(
  co: BillableChangeOrder,
): ActionBuildResult {
  if (co.status !== "approved") {
    throw new BillingActionError(
      "not_approved",
      `Change order ${co.number} is in status '${co.status}'. Only approved COs can be billed.`,
    );
  }
  const delta = co.clientPriceDeltaCents ?? 0;
  if (delta <= 0) {
    throw new BillingActionError(
      "non_positive_delta",
      `Change order ${co.number} has a non-positive client price delta. Negative or zero deltas can't be invoiced.`,
    );
  }

  const summaryFragment = co.summary?.trim() ? `: ${co.summary.trim()}` : "";
  return {
    lineItems: [
      {
        description: `Change order ${co.number}: ${co.title}${summaryFragment}`,
        quantity: 1,
        unitAmountCents: delta,
      },
    ],
    memo: null,
  };
}

/**
 * Operational state of a reimbursable expense with respect to billing.
 * Same derive-from-state model as ChangeOrder: linkage is a historical
 * pointer, the linked invoice's status determines current state.
 *
 *   none / linked-to-void  -> unbilled (recovery-eligible)
 *   draft / sent / overdue -> attached
 *   paid                   -> recovered
 */
export function getReimbursableBillingState(input: {
  invoicedClientInvoiceId: string | null;
  invoicedClientInvoice?: { status: string } | null;
  deletedAt?: Date | null;
}): ChangeOrderBillingState {
  if (input.deletedAt) return "unbilled";
  if (!input.invoicedClientInvoiceId) return "unbilled";
  if (!input.invoicedClientInvoice) return "attached";
  switch (input.invoicedClientInvoice.status) {
    case "void":
      return "unbilled";
    case "paid":
      return "recovered";
    default:
      return "attached";
  }
}

/**
 * Shape of a reimbursable that can be billed. Builder only checks structural
 * soundness (positive amount); the from-action route enforces eligibility
 * (linkage state vs invoice state) in the transactional WHERE clause.
 */
export interface BillableReimbursable {
  id: string;
  description: string;
  amountCents: number;
  markupPercent: number | null;
  category?: string | null;
  vendorName?: string | null;
}

/**
 * What a reimbursable actually bills for: cost plus its markup, rounded to the
 * cent. Exported because the invoicing screen totals unbilled expenses with
 * the same rule; two definitions is how a panel and the invoice it produces
 * end up disagreeing about the same expense.
 */
export function reimbursableBilledCents(
  amountCents: number,
  markupPercent: number | null | undefined,
): number {
  return Math.round(amountCents * (1 + (markupPercent ?? 0) / 100));
}

/**
 * Build line items for billing one or more reimbursables on a single invoice.
 * Each reimbursable becomes one line item; markup (if set) is applied to the
 * unit amount so the line shows the billed amount, not the cost.
 *
 * Throws if the list is empty or contains a non-positive amount.
 */
export function buildReimbursementLineItems(
  expenses: BillableReimbursable[],
): ActionBuildResult {
  if (expenses.length === 0) {
    throw new BillingActionError(
      "empty_selection",
      "At least one reimbursable expense must be selected.",
    );
  }

  const lineItems: InvoiceLineItem[] = expenses.map((exp) => {
    if (exp.amountCents <= 0) {
      throw new BillingActionError(
        "non_positive_amount",
        `Reimbursable "${exp.description}" has a non-positive amount.`,
      );
    }
    const billedCents = reimbursableBilledCents(
      exp.amountCents,
      exp.markupPercent,
    );
    const prefix = exp.category ? `${exp.category}: ` : "";
    const vendor = exp.vendorName ? ` (${exp.vendorName})` : "";
    return {
      description: `Reimbursable: ${prefix}${exp.description}${vendor}`,
      quantity: 1,
      unitAmountCents: billedCents,
    };
  });

  return { lineItems, memo: null };
}

/**
 * Bill whatever is left to invoice on this project. Amount is the project's
 * remainingToBillCents (approved - invoiced). Throws if the remaining balance
 * is zero or negative (fully billed, or over-billed).
 */
export function buildRemainingBalanceLineItems(
  financials: ProjectFinancials,
): ActionBuildResult {
  if (financials.approvedRevenueCents <= 0) {
    throw new BillingActionError(
      "no_contract",
      "Project has no approved contract value to bill against.",
    );
  }
  if (financials.remainingToBillCents <= 0) {
    throw new BillingActionError(
      "nothing_remaining",
      financials.remainingToBillCents === 0
        ? "This project is already fully billed."
        : "This project is over-billed; review existing invoices before adding more.",
    );
  }

  const label =
    financials.invoicedRevenueCents === 0
      ? "Project balance"
      : "Final balance (project value minus prior invoices)";

  return {
    lineItems: [
      {
        description: label,
        quantity: 1,
        unitAmountCents: financials.remainingToBillCents,
      },
    ],
    memo: null,
  };
}

/**
 * Human-readable label for a billing action, used in the picker UI and
 * activity-log entries.
 */
export function labelForAction(action: BillingAction): string {
  switch (action) {
    case "deposit":
      return "Bill Deposit";
    case "remaining_balance":
      return "Bill Remaining Balance";
    case "change_order":
      return "Bill Change Order";
    case "reimbursement":
      return "Bill Reimbursement";
    case "manual":
      return "Create Manual Invoice";
  }
}

/**
 * Whether a primary action is currently available given the project's
 * financial state. Drives the enabled/disabled state of the action cards.
 */
export function actionAvailability(
  action: BillingAction,
  financials: ProjectFinancials,
): { available: boolean; reason?: string } {
  switch (action) {
    case "deposit":
      if (financials.approvedRevenueCents <= 0) {
        return { available: false, reason: "No contracted value set" };
      }
      if (financials.invoicedRevenueCents > 0) {
        return {
          available: false,
          reason: "Project already has invoices issued",
        };
      }
      return { available: true };
    case "remaining_balance":
      if (financials.approvedRevenueCents <= 0) {
        return { available: false, reason: "No contracted value set" };
      }
      if (financials.remainingToBillCents <= 0) {
        return {
          available: false,
          reason:
            financials.remainingToBillCents === 0
              ? "Fully billed"
              : "Over-billed; review existing invoices",
        };
      }
      return { available: true };
    case "change_order":
      if (financials.unbilledChangeOrderCount === 0) {
        return {
          available: false,
          reason: "No approved unbilled change orders",
        };
      }
      return { available: true };
    case "reimbursement":
      if (financials.unbilledReimbursableCount === 0) {
        return {
          available: false,
          reason: "No unbilled reimbursable expenses",
        };
      }
      return { available: true };
    case "manual":
      return { available: true };
  }
}
