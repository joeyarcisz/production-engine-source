import { prisma } from "./prisma";
import { computeBurnReport, type Pace } from "./burn-rate";
import { isoDayInZone } from "./dates";
import { outflowCents } from "./plaid-finance";

/**
 * What a job spent today and where it stands, for the On set page.
 *
 * "Today" is the workspace's calendar day. Receipt dates, bank dates and
 * shoot days are stored as UTC midnight of the day they name, so they are
 * compared by that date; a receipt with no date falls back to when it was
 * snapped, read in the workspace's zone.
 *
 * One purchase shows once, the same way the books count it
 * (lib/off-ledger-spend.ts): a card charge linked to a receipt is the
 * receipt, and a hot cost settled by a receipt or a charge is that purchase.
 */

export type TodayItemKind = "receipt" | "card" | "hot_cost";

export type TodayItem = {
  kind: TodayItemKind;
  label: string;
  amountCents: number;
  /** A hot cost nobody has approved yet. */
  unapproved?: boolean;
};

export type TodaysMoney = {
  /** YYYY-MM-DD in the workspace's zone. */
  date: string;
  items: TodayItem[];
  todayCents: number;
  /** The whole budget spread evenly over the shoot days; null without both. */
  dayBudgetCents: number | null;
  /** 1-based shoot day matching today, when today is a shoot day. */
  shootDay: number | null;
  daysTotal: number;
  spentToDateCents: number;
  committedCents: number;
  budgetCents: number;
  projectedCents: number;
  pace: Pace;
  /** Projected over (+) or under (-) budget, in whole percent. */
  variancePercent: number;
  /** No wrapped day yet, so the projection is not worth reading. */
  insufficientData: boolean;
  /** Budget categories running over, worst first. */
  overDepartments: { code: string; name: string; percentOfEstimate: number }[];
};

export type TodaySources = {
  receipts: { id: string; label: string; amountCents: number; day: string }[];
  charges: { transactionId: string; label: string; amountCents: number; day: string; receiptId: string | null }[];
  hotCosts: { id: string; label: string; amountCents: number; day: string; approved: boolean; settled: boolean }[];
};

/** Today's items, each purchase once, largest first. */
export function todaysItems(sources: TodaySources, today: string): TodayItem[] {
  const items: TodayItem[] = [
    ...sources.receipts.filter((r) => r.day === today).map((r) => ({ kind: "receipt" as const, label: r.label, amountCents: r.amountCents })),
    ...sources.charges
      .filter((c) => c.day === today && !c.receiptId)
      .map((c) => ({ kind: "card" as const, label: c.label, amountCents: c.amountCents })),
    ...sources.hotCosts
      .filter((h) => h.day === today && !h.settled)
      .map((h) => ({ kind: "hot_cost" as const, label: h.label, amountCents: h.amountCents, ...(h.approved ? {} : { unapproved: true }) })),
  ];
  return items.sort((a, b) => b.amountCents - a.amountCents);
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export async function loadTodaysMoney(projectId: string, timeZone: string, now = new Date()): Promise<TodaysMoney | null> {
  const today = isoDayInZone(now, timeZone);
  // Every date-only value for today lies within a day either side of now.
  const from = new Date(now.getTime() - 2 * 86_400_000);
  const to = new Date(now.getTime() + 2 * 86_400_000);

  let burn: Awaited<ReturnType<typeof computeBurnReport>>;
  try {
    burn = await computeBurnReport(projectId);
  } catch {
    return null;
  }

  const [receipts, reviews, hotCosts, scheduleDays] = await Promise.all([
    prisma.reimbursableExpense.findMany({
      where: {
        projectId,
        deletedAt: null,
        OR: [{ incurredAt: { gte: from, lte: to } }, { incurredAt: null, createdAt: { gte: from, lte: to } }],
      },
      select: { id: true, description: true, vendorName: true, amountCents: true, incurredAt: true, createdAt: true },
    }),
    prisma.plaidTransactionReview.findMany({
      where: { projectId, OR: [{ actualizationEntryId: { not: null } }, { disposition: "receipt" }] },
      select: { transactionId: true, reimbursableExpenseId: true, actualizationEntryId: true },
    }),
    prisma.hotCostEntry.findMany({
      where: { projectId, dpr: { shootDate: { gte: from, lte: to } } },
      select: {
        id: true,
        label: true,
        amountCents: true,
        approved: true,
        settledByReceiptId: true,
        settledByTransactionId: true,
        dpr: { select: { shootDate: true } },
      },
    }),
    prisma.scheduleDay.findMany({ where: { projectId }, select: { date: true }, orderBy: { date: "asc" } }),
  ]);
  const charges = reviews.length
    ? await prisma.plaidTransaction.findMany({
        where: { transactionId: { in: reviews.map((r) => r.transactionId) }, removedAt: null, date: { gte: from, lte: to } },
        select: { transactionId: true, name: true, merchantName: true, amount: true, date: true },
      })
    : [];

  // A link to a receipt or charge that has since left the books no longer
  // stands in for the purchase: a deleted receipt's charge shows as the
  // charge again, and a hot cost it settled shows as itself.
  const linkedReceiptIds = [
    ...reviews.map((r) => r.reimbursableExpenseId),
    ...hotCosts.map((h) => h.settledByReceiptId),
  ].filter((id): id is string => Boolean(id));
  const liveReceiptIds = new Set(
    (linkedReceiptIds.length
      ? await prisma.reimbursableExpense.findMany({
          where: { id: { in: [...new Set(linkedReceiptIds)] }, deletedAt: null },
          select: { id: true },
        })
      : []
    ).map((r) => r.id),
  );
  const settlingTransactionIds = hotCosts.map((h) => h.settledByTransactionId).filter((id): id is string => Boolean(id));
  const liveChargeIds = new Set(
    (settlingTransactionIds.length
      ? await prisma.plaidTransactionReview.findMany({
          where: { transactionId: { in: settlingTransactionIds }, projectId, actualizationEntryId: { not: null } },
          select: { transactionId: true },
        })
      : []
    ).map((r) => r.transactionId),
  );
  const receiptOf = new Map(
    reviews.map((r) => [r.transactionId, r.reimbursableExpenseId && liveReceiptIds.has(r.reimbursableExpenseId) ? r.reimbursableExpenseId : null]),
  );
  // A charge with no live receipt is spend only while it is coded, i.e. holds
  // its own actual; one left behind by a deleted receipt is back in the inbox.
  const codedCharge = new Set(reviews.filter((r) => r.actualizationEntryId).map((r) => r.transactionId));

  const items = todaysItems(
    {
      receipts: receipts.map((r) => ({
        id: r.id,
        label: r.vendorName?.trim() || r.description,
        amountCents: r.amountCents,
        day: r.incurredAt ? dayOf(r.incurredAt) : isoDayInZone(r.createdAt, timeZone),
      })),
      charges: charges.flatMap((c) => {
        const cents = outflowCents(c.amount.toNumber());
        const receiptId = receiptOf.get(c.transactionId) ?? null;
        return cents === null || (!receiptId && !codedCharge.has(c.transactionId))
          ? []
          : [{ transactionId: c.transactionId, label: c.merchantName?.trim() || c.name, amountCents: cents, day: dayOf(c.date), receiptId }];
      }),
      hotCosts: hotCosts.flatMap((h) =>
        h.dpr
          ? [{
              id: h.id,
              label: h.label,
              amountCents: h.amountCents,
              day: dayOf(h.dpr.shootDate),
              approved: h.approved,
              settled:
                (h.settledByReceiptId !== null && liveReceiptIds.has(h.settledByReceiptId)) ||
                (h.settledByTransactionId !== null && liveChargeIds.has(h.settledByTransactionId)),
            }]
          : [],
      ),
    },
    today,
  );

  const toCents = (dollars: number) => Math.round(dollars * 100);
  const shootDayIndex = scheduleDays.findIndex((d) => dayOf(d.date) === today);
  const budgetCents = toCents(burn.budgetGrandTotal);
  return {
    date: today,
    items,
    todayCents: items.reduce((sum, item) => sum + item.amountCents, 0),
    dayBudgetCents: budgetCents > 0 && burn.daysTotal > 0 ? Math.round(budgetCents / burn.daysTotal) : null,
    shootDay: shootDayIndex >= 0 ? shootDayIndex + 1 : null,
    daysTotal: burn.daysTotal,
    spentToDateCents: toCents(burn.spendToDate),
    committedCents: toCents(burn.committedToDate),
    budgetCents,
    projectedCents: toCents(burn.projectedEndOfShoot),
    pace: burn.pace,
    variancePercent: Math.round(burn.variancePercent * 100),
    insufficientData: burn.insufficientData,
    overDepartments: burn.byDepartment
      .filter((d) => d.pace === "over" && d.estimate > 0)
      .sort((a, b) => b.burnRatio - a.burnRatio)
      .map((d) => ({ code: d.code, name: d.name, percentOfEstimate: Math.round(d.burnRatio * 100) })),
  };
}
