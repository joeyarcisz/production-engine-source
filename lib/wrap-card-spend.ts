import { formatCents } from "./money";
import { prisma } from "./prisma";
import { listMissingReceipts, projectBankActivity } from "./plaid-finance-db";

/**
 * Card spend at wrap: what the bank and the shoot days still leave open on a
 * job before it closes. A card charge on the job with no receipt and no note
 * saying why, a charge dated inside the job's prep or shoot that nobody has
 * sorted, and a hot cost nobody approved each leave the actuals short or
 * unexplained after the job is closed and the crew have gone home.
 */

export type WrapCardSpend = {
  /** False when no bank is connected: the charge counts below are then zero, not "all clear". */
  bankConnected: boolean;
  /** Charges on this job's books with no receipt and no note. */
  noReceipt: { count: number; cents: number };
  /** Charges dated inside the job's prep or shoot, not sorted to any job. */
  unsorted: { count: number; cents: number };
  /** Charges on the job whose note says why there is no receipt. */
  noted: number;
  /** Hot costs logged on the job and not approved, so not on the books. */
  unapprovedHotCosts: { count: number; cents: number };
  /** Whether On set still lists this job (it takes receipts and notes there). */
  onSet: boolean;
};

export type WrapCardSpendItem = { key: "no_receipt" | "unsorted" | "hot_costs"; text: string; href: string; action: string };

function charges(count: number): string {
  return `${count} card charge${count === 1 ? "" : "s"}`;
}

/** The open items, in the order a producer clears them. Empty means the card spend is wrapped. */
export function wrapCardSpendItems(projectId: string, spend: WrapCardSpend): WrapCardSpendItem[] {
  const items: WrapCardSpendItem[] = [];
  const onSetHref = `/app/on-set?project=${projectId}`;
  if (spend.unsorted.count > 0) {
    items.push({
      key: "unsorted",
      text: `${charges(spend.unsorted.count)} from the shoot days, ${formatCents(spend.unsorted.cents)}, not sorted to a job yet.`,
      href: spend.onSet ? onSetHref : "/app/financials/bank",
      action: spend.onSet ? `Sort ${spend.unsorted.count === 1 ? "it" : "them"} on set` : "Sort bank spending",
    });
  }
  if (spend.noReceipt.count > 0) {
    items.push({
      key: "no_receipt",
      text: `${charges(spend.noReceipt.count)} on this job, ${formatCents(spend.noReceipt.cents)}, with no receipt and no note saying why.`,
      // The Budget tab's Build panel, where Bank activity lists them.
      href: spend.onSet ? onSetHref : `/app/production/projects/${projectId}?tab=budget&panel=build`,
      action: spend.onSet
        ? `Snap or note ${spend.noReceipt.count === 1 ? "it" : "them"} on set`
        : `See ${spend.noReceipt.count === 1 ? "it" : "them"} on the budget`,
    });
  }
  if (spend.unapprovedHotCosts.count > 0) {
    const n = spend.unapprovedHotCosts.count;
    items.push({
      key: "hot_costs",
      text: `${n} hot cost${n === 1 ? "" : "s"}, ${formatCents(spend.unapprovedHotCosts.cents)}, not approved, so not on the books.`,
      href: `/app/production/projects/${projectId}/shoot/hot-costs`,
      action: "Review hot costs",
    });
  }
  return items;
}

/**
 * Reads the job's card spend at wrap. With no bank connected only the hot
 * costs are read: "every charge has its receipt" would be a claim about
 * charges nobody can see.
 */
export async function loadWrapCardSpend(projectId: string): Promise<WrapCardSpend> {
  const [bankCount, hotCosts] = await Promise.all([
    prisma.plaidItem.count(),
    prisma.hotCostEntry.findMany({ where: { projectId, approved: false }, select: { amountCents: true } }),
  ]);
  const sum = (rows: { amountCents: number }[]) => rows.reduce((total, row) => total + row.amountCents, 0);
  const unapprovedHotCosts = { count: hotCosts.length, cents: sum(hotCosts) };
  if (bankCount === 0) {
    const none = { count: 0, cents: 0 };
    return { bankConnected: false, noReceipt: none, unsorted: none, noted: 0, unapprovedHotCosts, onSet: false };
  }
  const [missing, activity] = await Promise.all([listMissingReceipts(projectId), projectBankActivity(projectId)]);
  const coded = missing.rows.filter((row) => row.why === "coded");
  const unsorted = missing.rows.filter((row) => row.why === "shoot");
  return {
    bankConnected: true,
    noReceipt: { count: coded.length, cents: sum(coded) },
    unsorted: { count: unsorted.length, cents: sum(unsorted) },
    noted: activity.coded.filter((row) => row.noReceiptNote).length,
    unapprovedHotCosts,
    onSet: activity.onSet,
  };
}
