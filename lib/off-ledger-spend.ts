import { prisma } from "./prisma";
import { HOT_COST_LABEL_PREFIX, LABOR_HOT_COST_CATEGORIES, PURCHASE_HOT_COST_CATEGORIES } from "./hot-cost-match";

/**
 * Spend that is on a project's books but not in the commitment ledger.
 *
 * EFC and the burn report read the ledger: a vendor invoice, a crew bill or a
 * QuickBooks payment lands there as "paid" and voids its "committed" row. A
 * receipt snapped on set, a card charge coded from the bank and a wrapped
 * hot cost bought on the day book only an ActualizationEntry, so a
 * producer's burn left out every card and petty-cash dollar.
 *
 * `actual` is those entries, each once:
 * - a receipt's actual (reimbursableExpenseId set);
 * - a coded bank charge's actual (PlaidTransactionReview.actualizationEntryId);
 * - a purchase hot cost's actual (lib/hot-cost-match.ts categories).
 * A vendor invoice's actual is never here: its ledger "paid" row counts it.
 * Labor hot costs (overtime, meal penalties, extra day players) are paid
 * through crew bills, so they stay in committed until the bill is paid.
 *
 * `settledHotCostIds` are hot costs now counted as spend: a purchase hot cost
 * in `actual`, as itself or as the receipt or charge that settled it, and a
 * labor hot cost whose crew bill (paidOnCrewInvoiceId) is paid, in that
 * bill's ledger "paid" row. Their ledger "committed" row, which nothing ever
 * voids, must leave committed, or the forecast (actual + committed) counts
 * them twice.
 */
export type OffLedgerSpend = {
  actual: { department: string | null; amountCents: number }[];
  settledHotCostIds: Set<string>;
};

type HotCostNote = { source?: string; hotCostId?: string };

export async function offLedgerSpend(projectId: string): Promise<OffLedgerSpend> {
  const [receiptEntries, codedReviews, hotCostEntries, purchaseHotCosts, laborHotCosts] = await Promise.all([
    prisma.actualizationEntry.findMany({
      where: { projectId, reimbursableExpenseId: { not: null }, vendorInvoiceId: null },
      select: { id: true, department: true, actualCents: true },
    }),
    prisma.plaidTransactionReview.findMany({
      where: { projectId, actualizationEntryId: { not: null } },
      select: { actualizationEntryId: true },
    }),
    prisma.actualizationEntry.findMany({
      where: { projectId, label: { startsWith: HOT_COST_LABEL_PREFIX }, vendorInvoiceId: null, reimbursableExpenseId: null },
      select: { id: true, department: true, actualCents: true, varianceNote: true },
    }),
    prisma.hotCostEntry.findMany({
      where: { projectId, category: { in: [...PURCHASE_HOT_COST_CATEGORIES] } },
      select: { id: true, settledByReceiptId: true, settledByTransactionId: true },
    }),
    prisma.hotCostEntry.findMany({
      where: { projectId, category: { in: [...LABOR_HOT_COST_CATEGORIES] }, paidOnCrewInvoiceId: { not: null } },
      select: { id: true, paidOnCrewInvoiceId: true },
    }),
  ]);
  const crewBillIds = [...new Set(laborHotCosts.map((h) => h.paidOnCrewInvoiceId as string))];
  const paidCrewBills = new Set(
    (crewBillIds.length
      ? await prisma.crewInvoice.findMany({
          where: { id: { in: crewBillIds }, status: "PAID", document: { projectId } },
          select: { id: true },
        })
      : []
    ).map((bill) => bill.id),
  );
  const bankEntryIds = codedReviews.map((r) => r.actualizationEntryId).filter((id): id is string => Boolean(id));
  const bankEntries = bankEntryIds.length
    ? await prisma.actualizationEntry.findMany({
        where: { id: { in: bankEntryIds }, projectId, vendorInvoiceId: null, reimbursableExpenseId: null },
        select: { id: true, department: true, actualCents: true },
      })
    : [];

  const purchaseIds = new Set(purchaseHotCosts.map((h) => h.id));
  const settledHotCostIds = new Set(
    purchaseHotCosts.filter((h) => h.settledByReceiptId || h.settledByTransactionId).map((h) => h.id),
  );
  const purchaseHotCostEntries = hotCostEntries.filter((entry) => {
    const note = (entry.varianceNote ?? {}) as HotCostNote;
    if (note.source !== "dpr_hot_cost" || !note.hotCostId || !purchaseIds.has(note.hotCostId)) return false;
    settledHotCostIds.add(note.hotCostId);
    return true;
  });
  for (const h of laborHotCosts) {
    if (paidCrewBills.has(h.paidOnCrewInvoiceId as string)) settledHotCostIds.add(h.id);
  }

  const seen = new Set<string>();
  const actual: OffLedgerSpend["actual"] = [];
  for (const entry of [...receiptEntries, ...bankEntries, ...purchaseHotCostEntries]) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    actual.push({ department: entry.department, amountCents: entry.actualCents });
  }
  return { actual, settledHotCostIds };
}

/** Ledger "committed" rows less the hot costs now counted as spend. */
export function outstandingCommitted<E extends { sourceType: string; sourceId: string }>(entries: E[], offLedger: OffLedgerSpend): E[] {
  return entries.filter((e) => !(e.sourceType === "hot_cost" && offLedger.settledHotCostIds.has(e.sourceId)));
}
