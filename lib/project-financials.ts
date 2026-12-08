import type { ClientInvoiceStatus } from "@prisma/client";
import { prisma } from "./prisma";
import {
  isPastDueInTimeZone,
  summarizeInvoicePayments,
  type PaymentLedgerRow,
} from "./client-invoice-payment";

/**
 * A client invoice reduced to the fields that decide billing and cash truth.
 * Subtotal is the pre-tax scope basis; total and receipts are tax-inclusive.
 */
export interface ClientInvoiceRevenueRow {
  status: ClientInvoiceStatus;
  subtotalCents?: number;
  totalCents: number;
  payments?: readonly PaymentLedgerRow[];
}

/**
 * Roll client invoices up into the three revenue lifecycle buckets.
 *
 * ClientInvoice is the SYSTEM OF RECORD for client billing. RevenueLedgerEntry
 * is a derived projection that only the two invoice API routes ever wrote, so
 * any invoice created by another path (the guided-example seed, the QuickBooks
 * mirror, a data import) left the ledger empty and the money surfaces read
 * $0.00 against a real paid invoice. Reading the invoices directly makes that
 * drift structurally impossible.
 *
 * Bucket semantics match lib/backlog-ar.ts so the two surfaces agree:
 *   - expected: pre-tax subtotals on draft invoices.
 *   - invoiced: pre-tax subtotals on every issued invoice.
 *   - received: active receipt rows, including partial payments and tax.
 *   - outstanding: tax-inclusive total less active receipt rows.
 *   - void invoices are excluded from every bucket.
 */
export function summarizeClientInvoiceRevenue(
  invoices: readonly ClientInvoiceRevenueRow[],
): {
  expectedCents: number;
  invoicedCents: number;
  billedTotalCents: number;
  receivedCents: number;
  outstandingCents: number;
} {
  let expectedCents = 0;
  let invoicedCents = 0;
  let billedTotalCents = 0;
  let receivedCents = 0;
  let outstandingCents = 0;
  for (const invoice of invoices) {
    if (invoice.status === "void") continue;
    const subtotalCents = invoice.subtotalCents ?? invoice.totalCents;
    if (invoice.status === "draft") {
      expectedCents += subtotalCents;
      continue;
    }
    const payment = summarizeInvoicePayments(
      invoice.totalCents,
      invoice.payments ?? [],
    );
    invoicedCents += subtotalCents;
    billedTotalCents += invoice.totalCents;
    receivedCents += payment.receivedCents;
    outstandingCents += payment.balanceCents;
  }
  return {
    expectedCents,
    invoicedCents,
    billedTotalCents,
    receivedCents,
    outstandingCents,
  };
}

/**
 * Project Financial Core, the single calculated summary every finance surface
 * reads from. Money attaches to the project, not to isolated pages.
 *
 * All amounts in cents to match the rest of the cents-typed schema
 * (ProjectBudget, ClientInvoice, RevenueLedgerEntry, CommitmentLedgerEntry).
 * Use formatCents() at UI boundaries.
 *
 * Sources, all read-only:
 *   - ProjectBudget.contractedBaseCents: the canonical signed price.
 *   - ChangeOrder.clientPriceDeltaCents: approved + pending deltas.
 *   - ClientInvoice: the system of record for client billing. Revenue is read
 *     from invoice status directly, never from a derived ledger projection.
 *   - RevenueLedgerEntry: non-client-invoice revenue (funding milestones,
 *     deposits, retention releases, document-based invoices).
 *   - CommitmentLedgerEntry: committed / invoiced / paid cost rows.
 *
 * Each lifecycle stage is its own row cohort. A single vendor commitment can
 * have a `committed` row (PO issued), an `invoiced` row (vendor billed), and a
 * `paid` row (we paid). Summing each stage independently is correct, the rows
 * are different events on the same source.
 */
export interface ProjectFinancials {
  projectId: string;

  // Revenue side
  /** contractedBaseCents + sum(approved CO deltas). The agreed project value. */
  approvedRevenueCents: number;
  /** Submitted-but-not-yet-approved CO deltas. Not part of approvedRevenue. */
  pendingRevenueCents: number;
  /** Future revenue projected: draft client invoices plus non-invoice ledger
   * rows at stage=expected (funding milestones, deposits). */
  expectedRevenueCents: number;
  /** Every issued client invoice (sent + overdue + paid) plus non-invoice
   * ledger rows at stage=invoiced. Paid still counts as billed. */
  invoicedRevenueCents: number;
  /** Active client-invoice receipts plus non-invoice ledger rows at stage=paid.
   * Cash actually collected. */
  receivedRevenueCents: number;
  /** approvedRevenue − invoicedRevenue. Can go negative if over-billed. */
  remainingToBillCents: number;
  /** Tax-inclusive invoice balances plus open non-invoice revenue. */
  remainingToCollectCents: number;

  // Cost side
  /** Sum of commitment ledger rows at stage=committed. */
  committedCostCents: number;
  /** Sum of commitment ledger rows at stage=invoiced. Counterparty has billed. */
  invoicedCostCents: number;
  /** Sum of commitment ledger rows at stage=paid. Cash we've paid out. */
  paidCostCents: number;
  /**
   * The Costs So Far headline: per source, max(invoiced + paid, committed),
   * then the sources added together (rollUpCostsSoFarCents).
   *
   * Stages are summed separately and a source sits in exactly one active
   * stage, because reconcileCommitmentLedgerEntry voids the others when a
   * cost moves on. So invoiced + paid double counts nothing, while max()
   * against committed keeps a purchase order and the vendor invoice billed
   * against it from being added together as two different costs.
   *
   * Paid used to be left out of this entirely. Every path that records money
   * actually leaving reconciles to stage=paid, which voided the invoiced row
   * it replaced, so paying a vendor invoice REMOVED its cost from the
   * headline and a crew invoice never appeared in it at all.
   */
  costsSoFarCents: number;

  // Margin & exposure
  /** approvedRevenue − costsSoFar. Live profitability estimate. */
  currentMarginCents: number;
  /** paidCost − receivedRevenue. Cash we've floated before being paid back. */
  floatedExposureCents: number;

  // Invoice headline
  /** Draft invoices plus issued, non-void invoices with a positive balance. */
  openInvoiceCount: number;
  /** Issued, non-void invoices with balance and a tenant-local past-due date. */
  overdueInvoiceCount: number;

  // Pressure signals from outside the cash flow
  /** Count of OverageRequest with resolvedAt = null. */
  unresolvedOverageCount: number;
  /** Sum of unresolved OverageRequest.amount (cents). Represents budget pressure not yet captured by a change order. */
  unresolvedOverageCents: number;

  // Recoverable change-order revenue (forgotten COs are a margin leak).
  // Eligibility derived from invoice state: no linkage OR linked invoice
  // status=void counts as unbilled. Deleted invoices collapse to NULL via
  // the FK's ON DELETE SET NULL.
  /** Approved COs with positive delta, eligible to bill (no linkage OR linked invoice voided). */
  unbilledChangeOrderCount: number;
  /** Sum of clientPriceDeltaCents across unbilled approved COs. */
  unbilledChangeOrderCents: number;
  /** approvedAt of the oldest unbilled approved CO, or null if none exist. */
  oldestUnbilledChangeOrderAt: Date | null;

  // Reimbursable expenses awaiting billback. Same derive-from-state predicate
  // as COs: linkage NULL or linked invoice voided counts as unbilled.
  /** Non-deleted reimbursables eligible to bill (no linkage OR linked invoice voided). */
  unbilledReimbursableCount: number;
  /** Sum of amountCents (post-markup if set) across unbilled reimbursables. */
  unbilledReimbursableCents: number;
  /** incurredAt (or createdAt) of the oldest unbilled reimbursable, or null. */
  oldestUnbilledReimbursableAt: Date | null;

  computedAt: Date;
}

/**
 * Compute the live financial summary for a project. Returns zeros when a
 * project has no ProjectBudget yet, so callers can render the panel on day 1.
 */
/**
 * The Costs So Far headline, as a function so it can be checked without a
 * database. See the costsSoFarCents field doc for why paid is added to
 * invoiced and why the pair is maxed against committed rather than added.
 */
export function computeCostsSoFarCents(stages: {
  committedCostCents: number;
  invoicedCostCents: number;
  paidCostCents: number;
}): number {
  return Math.max(
    stages.invoicedCostCents + stages.paidCostCents,
    stages.committedCostCents,
  );
}

/**
 * Costs So Far across a project's whole commitment ledger, rolled up per
 * source. The stage max is right for ONE source (a PO and the invoice billed
 * against it are the same money), and wrong across sources: a $450 hot cost
 * that only ever reaches `committed` and a $2,600 gaffer that only ever
 * reaches `paid` are different money, and the project-wide max reported
 * $2,600 for the pair. Group by (sourceType, sourceId), take the stage max
 * inside each group, then add the groups.
 *
 * A row may carry a `groupKey` when its source is the same money as another
 * source: a vendor invoice is written under its own id, but it bills the
 * purchase order it was received against, so the caller groups it under the
 * PO. Without that, PO committed $3,400 plus invoice paid $3,400 read
 * $6,800 (walked 2026-09-06).
 */
export function rollUpCostsSoFarCents(
  rows: ReadonlyArray<{
    sourceType: string;
    sourceId: string;
    lifecycleStage: string;
    amountCents: number;
    groupKey?: string;
  }>,
): number {
  const bySource = new Map<
    string,
    { committedCostCents: number; invoicedCostCents: number; paidCostCents: number }
  >();
  for (const row of rows) {
    const key = row.groupKey ?? `${row.sourceType}:${row.sourceId}`;
    const stages = bySource.get(key) ?? {
      committedCostCents: 0,
      invoicedCostCents: 0,
      paidCostCents: 0,
    };
    if (row.lifecycleStage === "committed") stages.committedCostCents += row.amountCents;
    else if (row.lifecycleStage === "invoiced") stages.invoicedCostCents += row.amountCents;
    else if (row.lifecycleStage === "paid") stages.paidCostCents += row.amountCents;
    bySource.set(key, stages);
  }
  let total = 0;
  for (const stages of bySource.values()) total += computeCostsSoFarCents(stages);
  return total;
}

export async function getProjectFinancials(
  projectId: string,
): Promise<ProjectFinancials> {
  const computedAt = new Date();

  const [
    budget,
    coSums,
    revenueByStage,
    commitmentByStage,
    clientInvoices,
    overageAgg,
    unbilledCoAgg,
    unbilledReimbursables,
    tenantConfig,
  ] = await Promise.all([
    prisma.projectBudget.findFirst({
      where: { projectId },
      select: { contractedBaseCents: true },
    }),
    prisma.changeOrder.groupBy({
      by: ["status"],
      where: { projectId, status: { in: ["approved", "submitted"] } },
      _sum: { clientPriceDeltaCents: true },
    }),
    // Client-invoice revenue is read from ClientInvoice below, so exclude that
    // source here or a ledger row and its invoice would both be counted.
    prisma.revenueLedgerEntry.groupBy({
      by: ["lifecycleStage"],
      where: {
        projectId,
        voidedAt: null,
        sourceType: { not: "client_invoice" },
      },
      _sum: { amountCents: true },
    }),
    // Per source, not per stage: Costs So Far adds sources and takes the
    // stage max within one (see rollUpCostsSoFarCents).
    prisma.commitmentLedgerEntry.groupBy({
      by: ["sourceType", "sourceId", "lifecycleStage"],
      where: { projectId, voidedAt: null },
      _sum: { amountCents: true },
    }),
    // Single read of the client-invoice system of record. Feeds both the
    // revenue buckets and the open/overdue headline counts, so the money tiles
    // and the invoice table on the same page can never disagree.
    prisma.clientInvoice.findMany({
      where: { projectId },
      select: {
        status: true,
        subtotalCents: true,
        totalCents: true,
        dueAt: true,
        payments: {
          select: {
            id: true,
            kind: true,
            amountCents: true,
            receivedAt: true,
            reversalOfPaymentId: true,
          },
        },
      },
    }),
    prisma.overageRequest.aggregate({
      where: { projectId, resolvedAt: null },
      _count: { _all: true },
      _sum: { amountCents: true },
    }),
    // Unbilled CO pool. OR predicate is the derive-from-state rule:
    // linkage NULL or linked invoice is void = eligible. Nullable relation
    // filter requires the `is:` wrapper in Prisma.
    prisma.changeOrder.aggregate({
      where: {
        projectId,
        status: "approved",
        clientPriceDeltaCents: { gt: 0 },
        OR: [
          { invoicedClientInvoiceId: null },
          { invoicedClientInvoice: { is: { status: "void" } } },
        ],
      },
      _count: { _all: true },
      _sum: { clientPriceDeltaCents: true },
      _min: { approvedAt: true },
    }),
    prisma.reimbursableExpense.findMany({
      where: {
        projectId,
        deletedAt: null,
        OR: [
          { invoicedClientInvoiceId: null },
          { invoicedClientInvoice: { is: { status: "void" } } },
        ],
      },
      select: {
        amountCents: true,
        markupPercent: true,
        incurredAt: true,
        createdAt: true,
      },
    }),
    prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
  ]);

  const reimbursableTotalCents = unbilledReimbursables.reduce(
    (sum, row) =>
      sum +
      Math.round(row.amountCents * (1 + (row.markupPercent ?? 0) / 100)),
    0,
  );
  const oldestUnbilledReimbursableAt = unbilledReimbursables.reduce<Date | null>(
    (oldest, row) => {
      const date = row.incurredAt ?? row.createdAt;
      return !oldest || date < oldest ? date : oldest;
    },
    null,
  );

  const contractedBaseCents = budget?.contractedBaseCents ?? 0;
  let approvedCoDeltaCents = 0;
  let pendingCoDeltaCents = 0;
  for (const row of coSums) {
    const delta = row._sum.clientPriceDeltaCents ?? 0;
    if (row.status === "approved") approvedCoDeltaCents = delta;
    else if (row.status === "submitted") pendingCoDeltaCents = delta;
  }

  const approvedRevenueCents = contractedBaseCents + approvedCoDeltaCents;
  const pendingRevenueCents = pendingCoDeltaCents;

  const invoiceRevenue = summarizeClientInvoiceRevenue(clientInvoices);
  const timeZone = tenantConfig?.ianaTimezone || "UTC";
  const openInvoiceCount = clientInvoices.filter(
    (invoice) =>
      invoice.status === "draft" ||
      (invoice.status !== "void" &&
        summarizeInvoicePayments(invoice.totalCents, invoice.payments)
          .balanceCents > 0),
  ).length;
  const overdueInvoiceCount = clientInvoices.filter(
    (invoice) =>
      invoice.status !== "draft" &&
      invoice.status !== "void" &&
      summarizeInvoicePayments(invoice.totalCents, invoice.payments)
        .balanceCents > 0 &&
      isPastDueInTimeZone(invoice.dueAt, computedAt, timeZone),
  ).length;

  const nonInvoiceExpectedCents =
    revenueByStage.find((r) => r.lifecycleStage === "expected")?._sum
      .amountCents ?? 0;
  const nonInvoiceInvoicedCents =
    revenueByStage.find((r) => r.lifecycleStage === "invoiced")?._sum
      .amountCents ?? 0;
  const nonInvoiceReceivedCents =
    revenueByStage.find((r) => r.lifecycleStage === "paid")?._sum
      .amountCents ?? 0;
  const expectedRevenueCents =
    nonInvoiceExpectedCents + invoiceRevenue.expectedCents;
  const invoicedRevenueCents =
    nonInvoiceInvoicedCents + invoiceRevenue.invoicedCents;
  const receivedRevenueCents =
    nonInvoiceReceivedCents + invoiceRevenue.receivedCents;

  // A vendor invoice bills the purchase order it was received against, so
  // its ledger rows roll up under that PO rather than as a second cost.
  const vendorInvoiceIds = commitmentByStage
    .filter((c) => c.sourceType === "vendor_invoice")
    .map((c) => c.sourceId);
  const purchaseOrderIdByVendorInvoiceId = new Map<string, string>(
    vendorInvoiceIds.length === 0
      ? []
      : (
          await prisma.vendorInvoice.findMany({
            where: { id: { in: vendorInvoiceIds } },
            select: { id: true, purchaseOrderId: true },
          })
        ).map((invoice) => [invoice.id, invoice.purchaseOrderId]),
  );
  const commitmentRows = commitmentByStage.map((c) => {
    const purchaseOrderId =
      c.sourceType === "vendor_invoice"
        ? purchaseOrderIdByVendorInvoiceId.get(c.sourceId)
        : undefined;
    return {
      sourceType: c.sourceType,
      sourceId: c.sourceId,
      lifecycleStage: c.lifecycleStage,
      amountCents: c._sum.amountCents ?? 0,
      ...(purchaseOrderId ? { groupKey: `purchase_order:${purchaseOrderId}` } : {}),
    };
  });
  const stageTotal = (stage: string) =>
    commitmentRows
      .filter((c) => c.lifecycleStage === stage)
      .reduce((sum, c) => sum + c.amountCents, 0);
  const committedCostCents = stageTotal("committed");
  const invoicedCostCents = stageTotal("invoiced");
  const paidCostCents = stageTotal("paid");
  const costsSoFarCents = rollUpCostsSoFarCents(commitmentRows);

  const remainingToBillCents = approvedRevenueCents - invoicedRevenueCents;
  const remainingToCollectCents =
    nonInvoiceInvoicedCents -
    nonInvoiceReceivedCents +
    invoiceRevenue.outstandingCents;
  // Costs So Far, not committed alone: crew paid with no PO behind it only
  // ever writes a `paid` row, and margin that ignored it read $2,600 high.
  const currentMarginCents = approvedRevenueCents - costsSoFarCents;
  const floatedExposureCents = paidCostCents - receivedRevenueCents;

  return {
    projectId,
    approvedRevenueCents,
    pendingRevenueCents,
    expectedRevenueCents,
    invoicedRevenueCents,
    receivedRevenueCents,
    remainingToBillCents,
    remainingToCollectCents,
    committedCostCents,
    invoicedCostCents,
    paidCostCents,
    costsSoFarCents,
    currentMarginCents,
    floatedExposureCents,
    openInvoiceCount,
    overdueInvoiceCount,
    unresolvedOverageCount: overageAgg._count._all ?? 0,
    unresolvedOverageCents: overageAgg._sum.amountCents ?? 0,
    unbilledChangeOrderCount: unbilledCoAgg._count._all ?? 0,
    unbilledChangeOrderCents: unbilledCoAgg._sum.clientPriceDeltaCents ?? 0,
    oldestUnbilledChangeOrderAt: unbilledCoAgg._min.approvedAt ?? null,
    unbilledReimbursableCount: unbilledReimbursables.length,
    unbilledReimbursableCents: reimbursableTotalCents,
    oldestUnbilledReimbursableAt,
    computedAt,
  };
}

/**
 * Format a cents amount as a USD string. Returns "$0" for zero (no em dash).
 * Negative values render with a leading minus.
 */
export function formatCents(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  const abs = Math.abs(dollars);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Suggested billing action for a project, derived from financials. Drives the
 * Wrap "Recommended billing action" line. Returns null when no action is needed
 * (e.g. project not yet contracted, or fully billed and collected).
 *
 * Discriminated by `kind`:
 *   - `create_invoice`: the consumer should fire the matching POST against
 *     /invoices/from-action (action + percentage included). This converts the
 *     recommendation from a sign into an executable button.
 *   - `payment_reminder`: no invoice to create; everything is billed and the
 *     producer just needs to nag a client. Consumer should link to the
 *     invoices list.
 */
export type SuggestedBillingAction =
  | {
      kind: "create_invoice";
      action: "deposit";
      label: string;
      amountCents: number;
      percentage: number;
    }
  | {
      kind: "create_invoice";
      action: "remaining_balance";
      label: string;
      amountCents: number;
    }
  | {
      kind: "payment_reminder";
      label: string;
      amountCents: number;
    };

export function suggestedBillingAction(
  financials: ProjectFinancials,
): SuggestedBillingAction | null {
  // No contract = no action.
  if (financials.approvedRevenueCents === 0) return null;

  // Approved but never invoiced = bill a deposit (50% default).
  if (financials.invoicedRevenueCents === 0) {
    const percentage = 50;
    const halfCents = Math.round(financials.approvedRevenueCents / 2);
    return {
      kind: "create_invoice",
      action: "deposit",
      label: "Send Deposit Invoice (50%)",
      amountCents: halfCents,
      percentage,
    };
  }

  // Outstanding balance to bill = send final balance invoice.
  if (financials.remainingToBillCents > 0) {
    return {
      kind: "create_invoice",
      action: "remaining_balance",
      label: "Send Final Balance Invoice",
      amountCents: financials.remainingToBillCents,
    };
  }

  // Everything billed, still waiting on payment = send a payment reminder.
  if (financials.remainingToCollectCents > 0) {
    return {
      kind: "payment_reminder",
      label: "Send Payment Reminder",
      amountCents: financials.remainingToCollectCents,
    };
  }

  return null;
}
