/**
 * Deposit matching for Plaid bank feeds. Pure: no database, no network.
 *
 * Plaid signs amounts from the account's point of view: money leaving is
 * positive and money coming in is negative. A deposit is therefore a
 * negative amount. A deposit matches an open client invoice only when it
 * equals the invoice's outstanding balance to the cent and lands inside the
 * invoice's date window. The result is a suggestion recorded on the bank
 * transaction; nothing here marks an invoice paid.
 */

export type DepositCandidate = {
  transactionId: string;
  /** Plaid sign convention: negative is money in. */
  amount: number;
  date: Date;
};

export type OpenInvoiceCandidate = {
  id: string;
  outstandingCents: number;
  issuedAt: Date | null;
  dueAt: Date | null;
};

export type MatchOptions = {
  /** Days before the issue date a deposit may land (an early payer). */
  daysBeforeIssue?: number;
  /** Days after the due date (or issue date when there is none) a deposit may land. */
  daysAfterDue?: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Money in, in whole cents, or null when the transaction is not a deposit. */
export function depositCents(amount: number): number | null {
  if (!Number.isFinite(amount) || amount >= 0) return null;
  return Math.round(-amount * 100);
}

function inWindow(date: Date, invoice: OpenInvoiceCandidate, options: Required<MatchOptions>): boolean {
  const start = invoice.issuedAt ?? invoice.dueAt;
  const end = invoice.dueAt ?? invoice.issuedAt;
  if (!start || !end) return false;
  const from = start.getTime() - options.daysBeforeIssue * DAY_MS;
  const to = end.getTime() + options.daysAfterDue * DAY_MS;
  const t = date.getTime();
  return t >= from && t <= to;
}

/**
 * Map of transactionId to the client invoice id it matches. A deposit that
 * fits more than one invoice is left unmatched rather than guessed, and each
 * invoice takes at most one deposit (the earliest).
 */
export function matchDepositsToInvoices(
  deposits: DepositCandidate[],
  invoices: OpenInvoiceCandidate[],
  options: MatchOptions = {},
): Map<string, string> {
  const opts: Required<MatchOptions> = {
    daysBeforeIssue: options.daysBeforeIssue ?? 7,
    daysAfterDue: options.daysAfterDue ?? 60,
  };
  const matches = new Map<string, string>();
  const taken = new Set<string>();
  const ordered = [...deposits].sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const deposit of ordered) {
    const cents = depositCents(deposit.amount);
    if (cents === null || cents === 0) continue;
    const fits = invoices.filter(
      (invoice) =>
        !taken.has(invoice.id) &&
        invoice.outstandingCents > 0 &&
        invoice.outstandingCents === cents &&
        inWindow(deposit.date, invoice, opts),
    );
    if (fits.length !== 1) continue;
    matches.set(deposit.transactionId, fits[0].id);
    taken.add(fits[0].id);
  }
  return matches;
}

// ---------------------------------------------------------------------------
// Withdrawal matching (money out, to vendor invoices)
// ---------------------------------------------------------------------------

export type WithdrawalCandidate = {
  transactionId: string;
  /** Plaid sign convention: positive is money out. */
  amount: number;
  date: Date;
};

export type OpenVendorInvoiceCandidate = {
  id: string;
  amountCents: number;
  invoiceDate: Date;
  dueDate: Date | null;
};

export type WithdrawalMatch = {
  transactionId: string;
  vendorInvoiceId: string;
  /**
   * True when exactly one invoice fit this withdrawal and that invoice fit no
   * other withdrawal. False marks a suggestion worth a second look rather
   * than an answer to act on automatically.
   */
  unique: boolean;
};

/** Money out, in whole cents, or null when the transaction is not a withdrawal. */
export function withdrawalCents(amount: number): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

function inVendorWindow(date: Date, invoice: OpenVendorInvoiceCandidate, options: Required<MatchOptions>): boolean {
  const start = invoice.invoiceDate;
  const end = invoice.dueDate ?? invoice.invoiceDate;
  const from = start.getTime() - options.daysBeforeIssue * DAY_MS;
  const to = end.getTime() + options.daysAfterDue * DAY_MS;
  const t = date.getTime();
  return t >= from && t <= to;
}

/**
 * A withdrawal matches an unpaid vendor invoice when the amount is exact to
 * the cent and the date lands in the invoice's window. Every withdrawal that
 * fits at least one invoice gets a suggestion, even when the fit is
 * ambiguous; `unique` is what tells the caller whether to act on it. An
 * invoice is never handed to two withdrawals as a unique match: if it fits
 * more than one, all of them come back non-unique.
 */
export function matchWithdrawalsToVendorInvoices(
  withdrawals: WithdrawalCandidate[],
  openVendorInvoices: OpenVendorInvoiceCandidate[],
  options: MatchOptions = {},
): WithdrawalMatch[] {
  const opts: Required<MatchOptions> = {
    daysBeforeIssue: options.daysBeforeIssue ?? 7,
    daysAfterDue: options.daysAfterDue ?? 60,
  };
  const candidatesByTransaction = new Map<string, OpenVendorInvoiceCandidate[]>();
  const matchCountByInvoice = new Map<string, number>();

  for (const withdrawal of withdrawals) {
    const cents = withdrawalCents(withdrawal.amount);
    if (cents === null || cents === 0) continue;
    const candidates = openVendorInvoices.filter(
      (invoice) => invoice.amountCents === cents && inVendorWindow(withdrawal.date, invoice, opts),
    );
    if (candidates.length === 0) continue;
    candidatesByTransaction.set(withdrawal.transactionId, candidates);
    for (const candidate of candidates) {
      matchCountByInvoice.set(candidate.id, (matchCountByInvoice.get(candidate.id) ?? 0) + 1);
    }
  }

  const results: WithdrawalMatch[] = [];
  for (const withdrawal of withdrawals) {
    const candidates = candidatesByTransaction.get(withdrawal.transactionId);
    if (!candidates) continue;
    const suggestion = candidates[0];
    const unique = candidates.length === 1 && matchCountByInvoice.get(suggestion.id) === 1;
    results.push({ transactionId: withdrawal.transactionId, vendorInvoiceId: suggestion.id, unique });
  }
  return results;
}
