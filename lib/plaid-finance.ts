/**
 * Bank feed money logic that needs no database and no network: crew bill
 * matching, spend-coding suggestions, merchant rules and the cash outlook.
 * The database half is lib/plaid-finance-db.ts.
 *
 * Plaid signs amounts from the account's point of view: money leaving is
 * positive and money coming in is negative. Everything here returns whole
 * cents and suggests; nothing here marks anything paid or posts an actual.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Money out, in whole cents, or null when the transaction is not a withdrawal. */
export function outflowCents(amount: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

// ---------------------------------------------------------------------------
// Crew bills
// ---------------------------------------------------------------------------

export type WithdrawalCandidate = {
  transactionId: string;
  /** Plaid sign convention: positive is money out. */
  amount: number;
  date: Date;
  /** Crew invoice ids this withdrawal was already told "not this one". */
  dismissedCrewInvoiceIds?: readonly string[];
};

export type CrewBillCandidate = {
  id: string;
  amountCents: number;
  /** When the bill was raised; payment lands after it. */
  raisedAt: Date;
};

export type CrewBillMatch = {
  transactionId: string;
  crewInvoiceId: string;
  /**
   * True only when this withdrawal fits exactly one bill AND that bill is fit
   * by exactly one withdrawal. Only a unique match gets one-click Mark paid.
   */
  unique: boolean;
};

export type CrewMatchOptions = {
  /** Days before the bill was raised a payment may land (paid on the day). */
  daysBefore?: number;
  /** Days after the bill was raised a payment may land. */
  daysAfter?: number;
};

/**
 * Every (withdrawal, crew bill) pair with the exact amount inside the window.
 * A pair is a suggestion; `unique` says whether it is unambiguous.
 */
export function matchWithdrawalsToCrewBills(
  withdrawals: readonly WithdrawalCandidate[],
  bills: readonly CrewBillCandidate[],
  options: CrewMatchOptions = {},
): CrewBillMatch[] {
  const daysBefore = options.daysBefore ?? 3;
  const daysAfter = options.daysAfter ?? 60;
  const pairs: { transactionId: string; crewInvoiceId: string }[] = [];
  for (const withdrawal of withdrawals) {
    const cents = outflowCents(withdrawal.amount);
    if (cents === null) continue;
    const dismissed = new Set(withdrawal.dismissedCrewInvoiceIds ?? []);
    const t = withdrawal.date.getTime();
    for (const bill of bills) {
      if (bill.amountCents <= 0 || bill.amountCents !== cents || dismissed.has(bill.id)) continue;
      const from = bill.raisedAt.getTime() - daysBefore * DAY_MS;
      const to = bill.raisedAt.getTime() + daysAfter * DAY_MS;
      if (t < from || t > to) continue;
      pairs.push({ transactionId: withdrawal.transactionId, crewInvoiceId: bill.id });
    }
  }
  const perTransaction = new Map<string, number>();
  const perBill = new Map<string, number>();
  for (const pair of pairs) {
    perTransaction.set(pair.transactionId, (perTransaction.get(pair.transactionId) ?? 0) + 1);
    perBill.set(pair.crewInvoiceId, (perBill.get(pair.crewInvoiceId) ?? 0) + 1);
  }
  return pairs.map((pair) => ({
    ...pair,
    unique: perTransaction.get(pair.transactionId) === 1 && perBill.get(pair.crewInvoiceId) === 1,
  }));
}

// ---------------------------------------------------------------------------
// Spend coding
// ---------------------------------------------------------------------------

/** "SQ *ACME GRIP #0042  " and "Acme Grip" key the same merchant. */
export function merchantKey(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .toLowerCase()
    .replace(/^(sq|tst|sp|pp|paypal)\s*\*\s*/, "")
    .replace(/#\s*\d+/g, " ")
    .replace(/\d{3,}/g, " ")
    .replace(/[^a-z0-9&' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type MerchantRuleLike = {
  id: string;
  merchantKey: string;
  merchantLabel: string;
  category: string | null;
  markPersonal: boolean;
};

/**
 * The rule that covers a transaction, matched on the merchant name when Plaid
 * gave one and on the raw description otherwise. The longest rule key that
 * the transaction's key starts with wins, so "b&h photo" beats "b&h".
 */
export function ruleForTransaction(
  transaction: { merchantName: string | null; name: string },
  rules: readonly MerchantRuleLike[],
): MerchantRuleLike | null {
  const keys = [merchantKey(transaction.merchantName), merchantKey(transaction.name)].filter(Boolean);
  let best: MerchantRuleLike | null = null;
  for (const rule of rules) {
    if (!rule.merchantKey) continue;
    const hit = keys.some((key) => key === rule.merchantKey || key.startsWith(`${rule.merchantKey} `));
    if (hit && (!best || rule.merchantKey.length > best.merchantKey.length)) best = rule;
  }
  return best;
}

export type ProjectWindow = {
  id: string;
  name: string;
  startDate: Date | null;
  endDate: Date | null;
};

export type ProjectSuggestion = {
  projectId: string;
  projectName: string;
  reason: string;
};

function shortDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

/**
 * Projects whose prep-through-shoot window holds the transaction date. Prep
 * is taken as `prepDays` before the start date, since a project carries only
 * start and end dates. The tightest window comes first, because a charge
 * inside a three-day shoot says more than one inside a three-month job.
 */
export function suggestProjectsForDate(
  date: Date,
  projects: readonly ProjectWindow[],
  prepDays = 14,
): ProjectSuggestion[] {
  const t = date.getTime();
  const hits: { project: ProjectWindow; span: number; inShoot: boolean }[] = [];
  for (const project of projects) {
    if (!project.startDate) continue;
    const end = project.endDate ?? project.startDate;
    const prepStart = project.startDate.getTime() - prepDays * DAY_MS;
    // End of the last day, so a charge dated on the wrap day counts.
    const until = end.getTime() + DAY_MS - 1;
    if (t < prepStart || t > until) continue;
    hits.push({ project, span: until - prepStart, inShoot: t >= project.startDate.getTime() });
  }
  hits.sort((a, b) => a.span - b.span);
  return hits.map(({ project, inShoot }) => {
    const end = project.endDate ?? project.startDate!;
    const window = `${shortDate(project.startDate!)} to ${shortDate(end)}`;
    return {
      projectId: project.id,
      projectName: project.name,
      reason: inShoot
        ? `Dated during ${project.name}'s shoot dates (${window}).`
        : `Dated during ${project.name}'s prep, before shooting ${window}.`,
    };
  });
}

/** The budget line a category points at: an exact category match, first by sort order. */
export function budgetLineForCategory<T extends { id: string; category: string; sortOrder?: number }>(
  category: string | null | undefined,
  lines: readonly T[],
): T | null {
  if (!category) return null;
  const wanted = category.trim().toLowerCase();
  const hits = lines.filter((line) => line.category.trim().toLowerCase() === wanted);
  hits.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  return hits[0] ?? null;
}

// ---------------------------------------------------------------------------
// Receipts and card charges
// ---------------------------------------------------------------------------

/**
 * How far a card charge can sit from its receipt's date: a day before (a
 * receipt dated the next morning) to five after (the bank posts it late).
 */
export const RECEIPT_MATCH_DAYS = { before: 1, after: 5 } as const;

export type ReceiptLike = {
  id: string;
  amountCents: number;
  /** When it was bought; the receipt's upload date stands in when unknown. */
  date: Date;
  vendorName: string | null;
};

export type ChargeLike = {
  transactionId: string;
  amountCents: number;
  date: Date;
  merchantName: string | null;
  name: string;
};

function tokens(text: string | null | undefined): Set<string> {
  return new Set(merchantKey(text).split(" ").filter((word) => word.length >= 3));
}

/** True when the receipt's vendor and the bank's merchant share a word. */
export function merchantsAgree(vendorName: string | null, charge: Pick<ChargeLike, "merchantName" | "name">): boolean {
  const vendor = tokens(vendorName);
  if (vendor.size === 0) return false;
  const bank = new Set([...tokens(charge.merchantName), ...tokens(charge.name)]);
  return [...vendor].some((word) => bank.has(word));
}

/** Card charges that could be this receipt: the same cents, inside the date window. */
export function chargesForReceipt<C extends ChargeLike>(receipt: ReceiptLike, charges: readonly C[]): C[] {
  const from = receipt.date.getTime() - RECEIPT_MATCH_DAYS.before * DAY_MS;
  const until = receipt.date.getTime() + (RECEIPT_MATCH_DAYS.after + 1) * DAY_MS - 1;
  return charges.filter((c) => c.amountCents === receipt.amountCents && c.date.getTime() >= from && c.date.getTime() <= until);
}

/**
 * The one card charge a receipt is, or null when it cannot be told apart.
 * One same-amount charge in the window is the match. Several are narrowed to
 * the ones whose merchant shares a word with the receipt's vendor, and only a
 * single survivor counts: two $40 Shell charges on one shoot stay a question
 * for the producer, never a guess.
 */
export function pickChargeForReceipt<C extends ChargeLike>(receipt: ReceiptLike, charges: readonly C[]): C | null {
  const inWindow = chargesForReceipt(receipt, charges);
  if (inWindow.length === 1) return inWindow[0];
  const agreeing = inWindow.filter((c) => merchantsAgree(receipt.vendorName, c));
  return agreeing.length === 1 ? agreeing[0] : null;
}

/**
 * Words that put a bank charge on a budget line, by Plaid's
 * personal_finance_category primary. Matched against the line's description,
 * so a budget that says "Craft service" or "Fuel" is found whatever AICP
 * letter it sits under.
 */
const LINE_WORDS_BY_BANK_CATEGORY: Record<string, readonly string[]> = {
  FOOD_AND_DRINK: ["craft", "catering", "meal", "meals", "food", "lunch", "breakfast", "dinner", "coffee", "per diem"],
  TRANSPORTATION: ["fuel", "gas", "mileage", "parking", "transport", "transportation", "van", "truck", "vehicle", "tolls", "car"],
  TRAVEL: ["travel", "airfare", "flight", "flights", "hotel", "hotels", "lodging", "per diem", "car rental"],
  GENERAL_MERCHANDISE: ["expendable", "expendables", "supplies", "props", "wardrobe", "set dressing", "hardware"],
  HOME_IMPROVEMENT: ["expendable", "expendables", "hardware", "supplies", "set dressing", "construction", "props"],
  RENT_AND_UTILITIES: ["location", "locations", "studio", "stage", "rental", "power", "generator"],
  GENERAL_SERVICES: ["permit", "permits", "insurance", "shipping", "messenger", "courier", "storage"],
  ENTERTAINMENT: ["location", "studio", "tickets"],
  PERSONAL_CARE: ["wardrobe", "hair", "makeup", "grooming"],
};

/** The AICP letter a bank category most often belongs under, as a fallback. */
const AICP_BY_BANK_CATEGORY: Record<string, string> = {
  FOOD_AND_DRINK: "A",
  TRANSPORTATION: "D",
  TRAVEL: "D",
  GENERAL_MERCHANDISE: "E",
  HOME_IMPROVEMENT: "E",
  RENT_AND_UTILITIES: "F",
  GENERAL_SERVICES: "I",
};

/**
 * The budget line a bank charge probably belongs on, from Plaid's category:
 * a line whose description names what the charge is (fuel, craft, hotel)
 * first, then the first line under the AICP letter such charges usually sit
 * under. Null when the category says nothing useful; the producer picks.
 */
export function budgetLineForBankCategory<T extends { id: string; category: string; description: string; sortOrder?: number }>(
  bankCategory: string | null | undefined,
  lines: readonly T[],
): T | null {
  if (!bankCategory) return null;
  const key = bankCategory.trim().toUpperCase();
  const words = LINE_WORDS_BY_BANK_CATEGORY[key] ?? [];
  const ordered = [...lines].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  for (const word of words) {
    const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    const hit = ordered.find((line) => pattern.test(line.description));
    if (hit) return hit;
  }
  const letter = AICP_BY_BANK_CATEGORY[key];
  return letter ? budgetLineForCategory(letter, ordered) : null;
}

// ---------------------------------------------------------------------------
// Cash outlook
// ---------------------------------------------------------------------------

export type OutlookItem = {
  kind: "client_invoice" | "crew_bill" | "vendor_invoice";
  id: string;
  label: string;
  cents: number;
  dueAt: Date | null;
};

export type OutlookHorizon = {
  days: number;
  availableCents: number;
  incomingCents: number;
  outgoingCents: number;
  projectedCents: number;
  incoming: OutlookItem[];
  outgoing: OutlookItem[];
};

export type CashOutlook = {
  availableCents: number;
  horizons: OutlookHorizon[];
  /** Money owed to you with no due date: shown, never counted. */
  undatedIncoming: OutlookItem[];
};

/**
 * Available cash plus what clients owe by each horizon, less what is owed out
 * by each horizon. Overdue items count in every horizon, since they are owed
 * now. Money owed OUT with no due date counts from day one, because a crew
 * bill without a due date is due when the crew member asks. Money owed IN
 * with no due date is left out and listed, because counting on it would make
 * the number look better than the bank will.
 */
export function computeCashOutlook(input: {
  availableCents: number;
  receivables: readonly OutlookItem[];
  payables: readonly OutlookItem[];
  today: Date;
  horizons?: readonly number[];
}): CashOutlook {
  const horizons = input.horizons ?? [30, 60, 90];
  const start = Date.UTC(input.today.getUTCFullYear(), input.today.getUTCMonth(), input.today.getUTCDate());
  const within = (item: OutlookItem, days: number, undatedCounts: boolean) =>
    item.dueAt ? item.dueAt.getTime() < start + (days + 1) * DAY_MS : undatedCounts;
  return {
    availableCents: input.availableCents,
    undatedIncoming: input.receivables.filter((item) => !item.dueAt && item.cents > 0),
    horizons: horizons.map((days) => {
      const incoming = input.receivables.filter((item) => item.cents > 0 && within(item, days, false));
      const outgoing = input.payables.filter((item) => item.cents > 0 && within(item, days, true));
      const incomingCents = incoming.reduce((sum, item) => sum + item.cents, 0);
      const outgoingCents = outgoing.reduce((sum, item) => sum + item.cents, 0);
      return {
        days,
        availableCents: input.availableCents,
        incomingCents,
        outgoingCents,
        projectedCents: input.availableCents + incomingCents - outgoingCents,
        incoming,
        outgoing,
      };
    }),
  };
}

/** Account types whose balance is the workspace's own money (not a card or a loan). */
export function countsAsCash(type: string | null | undefined): boolean {
  return type === "depository" || type === null || type === undefined;
}

/** The balance to count for an account: available when Plaid reports it, else current. */
export function accountCashCents(account: { availableBalance: number | null; currentBalance: number | null }): number {
  const value = account.availableBalance ?? account.currentBalance ?? 0;
  return Math.round(value * 100);
}
