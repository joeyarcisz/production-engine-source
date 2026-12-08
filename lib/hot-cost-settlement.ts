import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { persistActualizationSummary } from "./actualization-summary";
import { takeAdvisoryTransactionLock } from "./sequence-number";
import { HOT_COST_LABEL_PREFIX, PURCHASE_HOT_COST_CATEGORIES, settleHotCosts, type BookedPurchase } from "./hot-cost-match";

export { HOT_COST_LABEL_PREFIX };
import { outflowCents } from "./plaid-finance";

/** Hot-cost actuals, settled by receipts and card charges (lib/hot-cost-match.ts). */


type HotCostNote = { source?: string; hotCostId?: string };

/**
 * Brings a project's hot-cost actuals in line: every approved hot cost on a
 * wrapped DPR books one actual unless a receipt or bank charge settles it.
 * Idempotent, and safe to call after any change to a hot cost, a receipt or
 * a coded charge on the project.
 */
export async function reconcileHotCostActuals(projectId: string): Promise<{ created: number; removed: number; settled: number }> {
  const { tenantId } = requireTenant();
  const result = await prisma.$transaction(async (tx) => {
    await takeAdvisoryTransactionLock(tx, `hot-cost-actuals:${tenantId}:${projectId}`);
    const hotCosts = await tx.hotCostEntry.findMany({
      where: { projectId, approved: true, dpr: { status: "wrapped" } },
      select: {
        id: true,
        amountCents: true,
        occurredAt: true,
        category: true,
        department: true,
        label: true,
        settledByReceiptId: true,
        settledByTransactionId: true,
        keepOwnActual: true,
        dpr: { select: { id: true, shootDate: true } },
      },
    });

    const receipts = await tx.reimbursableExpense.findMany({
      where: { projectId, deletedAt: null, budgetLineItemId: { not: null } },
      select: { id: true, amountCents: true, incurredAt: true, createdAt: true },
    });
    const codedReviews = await tx.plaidTransactionReview.findMany({
      where: { projectId, actualizationEntryId: { not: null } },
      select: { transactionId: true },
    });
    const charges = codedReviews.length
      ? await tx.plaidTransaction.findMany({
          where: { transactionId: { in: codedReviews.map((r) => r.transactionId) }, removedAt: null },
          select: { transactionId: true, date: true, amount: true },
        })
      : [];
    const purchases: BookedPurchase[] = [
      ...receipts.map((r) => ({ key: `receipt:${r.id}`, amountCents: r.amountCents, date: r.incurredAt ?? r.createdAt })),
      ...charges.flatMap((c) => {
        const cents = outflowCents(c.amount.toNumber());
        return cents === null ? [] : [{ key: `bank:${c.transactionId}`, amountCents: cents, date: c.date }];
      }),
    ];

    const settleable = hotCosts.filter((h) => !h.keepOwnActual && PURCHASE_HOT_COST_CATEGORIES.includes(h.category));
    const settlement = settleHotCosts(
      settleable.map((h) => ({
        id: h.id,
        amountCents: h.amountCents,
        date: h.dpr?.shootDate ?? h.occurredAt,
        settledKey: h.settledByReceiptId ? `receipt:${h.settledByReceiptId}` : h.settledByTransactionId ? `bank:${h.settledByTransactionId}` : null,
      })),
      purchases,
    );

    let settled = 0;
    for (const h of hotCosts) {
      const key = settlement.get(h.id) ?? null;
      const receiptId = key?.startsWith("receipt:") ? key.slice("receipt:".length) : null;
      const transactionId = key?.startsWith("bank:") ? key.slice("bank:".length) : null;
      if (key) settled += 1;
      if (receiptId !== h.settledByReceiptId || transactionId !== h.settledByTransactionId) {
        await tx.hotCostEntry.update({
          where: { id: h.id },
          data: { settledByReceiptId: receiptId, settledByTransactionId: transactionId },
        });
      }
    }

    const existing = await tx.actualizationEntry.findMany({
      where: { projectId, label: { startsWith: HOT_COST_LABEL_PREFIX } },
      select: { id: true, varianceNote: true },
    });
    const bookedFor = new Map<string, string[]>();
    for (const entry of existing) {
      const note = (entry.varianceNote ?? {}) as HotCostNote;
      if (note.source !== "dpr_hot_cost" || !note.hotCostId) continue;
      bookedFor.set(note.hotCostId, [...(bookedFor.get(note.hotCostId) ?? []), entry.id]);
    }

    const wanted = hotCosts.filter((h) => !settlement.get(h.id));
    const wantedIds = new Set(wanted.map((h) => h.id));
    // One actual per wanted hot cost; none for a settled, unapproved or deleted one.
    const stale = [...bookedFor.entries()].flatMap(([hotCostId, ids]) => (wantedIds.has(hotCostId) ? ids.slice(1) : ids));
    if (stale.length > 0) await tx.actualizationEntry.deleteMany({ where: { id: { in: stale } } });
    const missing = wanted.filter((h) => !bookedFor.has(h.id));
    if (missing.length > 0) {
      await tx.actualizationEntry.createMany({
        data: missing.map((h) => {
          const dateKey = (h.dpr?.shootDate ?? h.occurredAt).toISOString().slice(0, 10);
          return {
            tenantId,
            projectId,
            department: h.department ?? h.category,
            label: `${HOT_COST_LABEL_PREFIX}${dateKey}) · ${h.label}`,
            estimateCents: 0,
            actualCents: h.amountCents,
            varianceCents: h.amountCents,
            varianceNote: { source: "dpr_hot_cost", dprId: h.dpr?.id ?? null, hotCostId: h.id },
            status: "open",
          };
        }),
      });
    }
    return { created: missing.length, removed: stale.length, settled };
  });
  if (result.created > 0 || result.removed > 0) await persistActualizationSummary(projectId);
  return result;
}
