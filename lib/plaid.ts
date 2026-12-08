/**
 * Plaid bank feeds: read-only balances and transactions.
 *
 * A thin fetch client for the handful of Plaid endpoints this needs, with no
 * SDK dependency, plus the database half that stores what Plaid returns.
 * Nothing in this file moves money. The products requested at Link are
 * ["transactions"] only, and no transfer, payment or auth endpoint is called.
 *
 * Environment: PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV (sandbox or
 * production, default sandbox). When the id or secret is missing every entry
 * point throws PlaidNotConfiguredError, which the routes answer with a 503.
 *
 * The Plaid access token is encrypted at rest with lib/mcp-credentials, the
 * same AES-256-GCM envelope the webhook URLs and MCP tokens use.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptCredentials, encryptCredentials } from "@/lib/mcp-credentials";
import { summarizeInvoicePayments } from "@/lib/client-invoice-payment";
import { matchDepositsToInvoices, matchWithdrawalsToVendorInvoices } from "@/lib/plaid-matching";
import { logError } from "@/lib/logger";
import { assertTenantPlanAllows, PlanFeatureError, planPausedMessage, tenantPlanAllows } from "@/lib/billing/plan-features";
import { PLAN_CATALOG } from "@/lib/billing/catalog";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import { requireTenant } from "@/lib/tenant-context";
import { canTransitionVendorPayment } from "@/lib/vendor-commitment-status";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { recordPaidRate, vendorRateCategory } from "@/lib/preferred-rate";
import {
  syncVendorInvoiceActualization,
  refreshVendorInvoiceActualizationSummary,
  type VendorInvoiceActualizationResult,
} from "@/lib/vendor-invoice-actualization";
import { autoLinkRecentReceipts, refreshSummaries, releaseCodedChargeToVendorInvoice } from "@/lib/plaid-finance-db";
import { afterPlaidSync, dismissedDepositTransactionIds, plaidItemFailed, plaidWebhookUrl, statusForPlaidError } from "@/lib/plaid-hooks";

export const PLAID_NOT_CONFIGURED = "Plaid is not configured";

export class PlaidNotConfiguredError extends Error {
  constructor() {
    super(PLAID_NOT_CONFIGURED);
    this.name = "PlaidNotConfiguredError";
  }
}

export class PlaidApiError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly status: number,
  ) {
    super(message);
    this.name = "PlaidApiError";
  }
}

type PlaidConfig = { clientId: string; secret: string; baseUrl: string };

export function plaidConfigured(): boolean {
  return Boolean(process.env.PLAID_CLIENT_ID?.trim() && process.env.PLAID_SECRET?.trim());
}

function plaidConfig(): PlaidConfig {
  const clientId = process.env.PLAID_CLIENT_ID?.trim();
  const secret = process.env.PLAID_SECRET?.trim();
  if (!clientId || !secret) throw new PlaidNotConfiguredError();
  const env = process.env.PLAID_ENV?.trim().toLowerCase() === "production" ? "production" : "sandbox";
  return { clientId, secret, baseUrl: `https://${env}.plaid.com` };
}

const REQUEST_TIMEOUT_MS = 20_000;

export async function plaidPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const config = plaidConfig();
  const res = await fetch(`${config.baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: config.clientId, secret: config.secret, ...body }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !json) {
    const code = typeof json?.error_code === "string" ? json.error_code : null;
    const message =
      (typeof json?.display_message === "string" && json.display_message) ||
      (typeof json?.error_message === "string" && json.error_message) ||
      `Plaid answered ${res.status}`;
    throw new PlaidApiError(message, code, res.status);
  }
  return json as T;
}

// ---------------------------------------------------------------------------
// Access token encryption
// ---------------------------------------------------------------------------

export function encryptAccessToken(accessToken: string): Uint8Array<ArrayBuffer> {
  return encryptCredentials({ accessToken });
}

export function decryptAccessToken(bytes: Uint8Array): string {
  const token = decryptCredentials(bytes).accessToken;
  if (!token) throw new Error("Stored Plaid access token is missing");
  return token;
}

// ---------------------------------------------------------------------------
// Client calls
// ---------------------------------------------------------------------------

export type PlaidBalance = {
  current: number | null;
  available: number | null;
  iso_currency_code: string | null;
};

export type PlaidAccountPayload = {
  account_id: string;
  name: string;
  official_name?: string | null;
  mask: string | null;
  type: string | null;
  subtype: string | null;
  balances: PlaidBalance;
};

export type PlaidTransactionPayload = {
  transaction_id: string;
  account_id: string;
  amount: number;
  date: string;
  name: string;
  merchant_name?: string | null;
  pending: boolean;
  personal_finance_category?: { primary?: string | null } | null;
  category?: string[] | null;
};

export async function createLinkToken(
  tenant: { id: string; name?: string | null },
  user: { id: string },
  // Update mode (Reconnect): an existing item's access token, and no products.
  options: { accessToken?: string } = {},
): Promise<string> {
  const webhook = plaidWebhookUrl(tenant.id);
  const res = await plaidPost<{ link_token: string }>("/link/token/create", {
    client_name: (tenant.name?.trim() || "Production Engine").slice(0, 30),
    user: { client_user_id: `${tenant.id}:${user.id}` },
    ...(options.accessToken ? { access_token: options.accessToken } : { products: ["transactions"] }),
    ...(webhook ? { webhook } : {}),
    country_codes: ["US"],
    language: "en",
  });
  return res.link_token;
}

export async function exchangePublicToken(publicToken: string): Promise<{ accessToken: string; itemId: string }> {
  const res = await plaidPost<{ access_token: string; item_id: string }>("/item/public_token/exchange", {
    public_token: publicToken,
  });
  return { accessToken: res.access_token, itemId: res.item_id };
}

export type SyncResult = {
  added: PlaidTransactionPayload[];
  modified: PlaidTransactionPayload[];
  removed: string[];
  accounts: PlaidAccountPayload[];
  nextCursor: string;
};

const MAX_SYNC_PAGES = 50;
const MAX_PAGINATION_RESTARTS = 3;

/**
 * Pages /transactions/sync from `cursor` until has_more is false. When Plaid
 * reports the data changed mid-pagination, the whole run restarts from the
 * original cursor, as Plaid's docs require; partial pages are discarded.
 */
export async function syncTransactions(accessToken: string, cursor: string | null): Promise<SyncResult> {
  for (let restart = 0; restart <= MAX_PAGINATION_RESTARTS; restart++) {
    const result: SyncResult = { added: [], modified: [], removed: [], accounts: [], nextCursor: cursor ?? "" };
    let pageCursor = cursor;
    let restarted = false;
    for (let page = 0; page < MAX_SYNC_PAGES; page++) {
      let res: {
        added: PlaidTransactionPayload[];
        modified: PlaidTransactionPayload[];
        removed: { transaction_id: string }[];
        accounts?: PlaidAccountPayload[];
        next_cursor: string;
        has_more: boolean;
      };
      try {
        res = await plaidPost("/transactions/sync", {
          access_token: accessToken,
          count: 500,
          ...(pageCursor ? { cursor: pageCursor } : {}),
        });
      } catch (error) {
        if (error instanceof PlaidApiError && error.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION") {
          restarted = true;
          break;
        }
        throw error;
      }
      result.added.push(...res.added);
      result.modified.push(...res.modified);
      result.removed.push(...res.removed.map((r) => r.transaction_id));
      if (res.accounts?.length) result.accounts = res.accounts;
      result.nextCursor = res.next_cursor;
      pageCursor = res.next_cursor;
      if (!res.has_more) return result;
    }
    if (!restarted) return result;
  }
  throw new PlaidApiError("Plaid kept changing the transactions while they were read. Try again.", "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", 409);
}

export async function refreshBalances(accessToken: string): Promise<PlaidAccountPayload[]> {
  const res = await plaidPost<{ accounts: PlaidAccountPayload[] }>("/accounts/balance/get", { access_token: accessToken });
  return res.accounts;
}

export async function getInstitutionName(accessToken: string): Promise<string | null> {
  try {
    const item = await plaidPost<{ item: { institution_id?: string | null } }>("/item/get", { access_token: accessToken });
    const institutionId = item.item.institution_id;
    if (!institutionId) return null;
    const inst = await plaidPost<{ institution: { name: string } }>("/institutions/get_by_id", {
      institution_id: institutionId,
      country_codes: ["US"],
    });
    return inst.institution.name;
  } catch {
    return null;
  }
}

export async function removeItem(accessToken: string): Promise<void> {
  await plaidPost("/item/remove", { access_token: accessToken });
}

// ---------------------------------------------------------------------------
// Database half. Every function below runs inside a tenant scope.
// ---------------------------------------------------------------------------

function money(value: number | null | undefined): Prisma.Decimal | null {
  return value === null || value === undefined || !Number.isFinite(value) ? null : new Prisma.Decimal(value.toFixed(2));
}

function categoryOf(t: PlaidTransactionPayload): string | null {
  return t.personal_finance_category?.primary ?? t.category?.[0] ?? null;
}

async function upsertAccounts(tenantId: string, itemId: string, accounts: PlaidAccountPayload[]) {
  const now = new Date();
  for (const account of accounts) {
    const fields = {
      name: account.official_name || account.name,
      mask: account.mask,
      type: account.type,
      subtype: account.subtype,
      currentBalance: money(account.balances.current),
      availableBalance: money(account.balances.available),
      isoCurrency: account.balances.iso_currency_code,
      balanceUpdatedAt: now,
    };
    const existing = await prisma.plaidAccount.findFirst({ where: { accountId: account.account_id }, select: { id: true } });
    if (existing) {
      await prisma.plaidAccount.update({ where: { id: existing.id }, data: fields });
    } else {
      await prisma.plaidAccount.create({ data: { tenantId, itemId, accountId: account.account_id, ...fields } });
    }
  }
}

/**
 * Plaid bills every connected bank each month, so a workspace connects at most
 * as many as its plan carries (lib/billing/catalog.ts). Checked before Link
 * opens for a new bank and again before the public token is exchanged: an
 * unexchanged token never becomes a billed connection.
 */
export async function assertBankConnectionAvailable(tenantId: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { planTier: true } });
  const limit = tenant ? PLAN_CATALOG[tenant.planTier].bankConnections : 0;
  const connected = await prisma.plaidItem.count({ where: { tenantId } });
  if (connected >= limit) {
    throw new PlanLimitError(
      `This workspace can connect up to ${limit} bank${limit === 1 ? "" : "s"}. Disconnect one to connect another.`,
    );
  }
}

/** Exchanges a Link public token and stores the new item with its accounts. */
export async function connectPlaidItem(tenantId: string, publicToken: string): Promise<{ itemId: string }> {
  await assertTenantPlanAllows("bankFeed", tenantId);
  await assertBankConnectionAvailable(tenantId);
  const { accessToken, itemId } = await exchangePublicToken(publicToken);
  const institutionName = await getInstitutionName(accessToken);
  await prisma.plaidItem.create({
    data: {
      tenantId,
      itemId,
      institutionName,
      accessTokenEncrypted: encryptAccessToken(accessToken),
    },
  });
  await syncPlaidItem(tenantId, itemId, { refreshBalances: true });
  return { itemId };
}

/**
 * Pulls new, changed and removed transactions for one item, stores balances,
 * and re-runs deposit matching. A Plaid error is recorded on the item rather
 * than thrown, so one broken bank login does not stop the others. A workspace
 * whose plan no longer carries the bank feed is skipped, from the webhook, the
 * cron and Sync now alike; its transactions stay readable.
 */
export async function syncPlaidItem(
  tenantId: string,
  itemId: string,
  options: { refreshBalances?: boolean } = {},
): Promise<{ added: number; modified: number; removed: number; error?: string; skipped?: "plan" }> {
  if (!(await tenantPlanAllows("bankFeed", tenantId))) return { added: 0, modified: 0, removed: 0, skipped: "plan" };
  const item = await prisma.plaidItem.findFirst({ where: { itemId } });
  if (!item) throw new Error("Bank connection not found");
  const accessToken = decryptAccessToken(item.accessTokenEncrypted);
  try {
    const sync = await syncTransactions(accessToken, item.cursor);
    const accounts = options.refreshBalances ? await refreshBalances(accessToken) : sync.accounts;
    await upsertAccounts(tenantId, itemId, accounts);
    const known = new Set(
      (await prisma.plaidAccount.findMany({ where: { itemId }, select: { accountId: true } })).map((a) => a.accountId),
    );
    for (const t of [...sync.added, ...sync.modified]) {
      if (!known.has(t.account_id)) continue;
      const fields = {
        date: new Date(`${t.date}T00:00:00Z`),
        name: t.name,
        merchantName: t.merchant_name ?? null,
        amount: new Prisma.Decimal(t.amount.toFixed(2)),
        pending: t.pending,
        category: categoryOf(t),
        removedAt: null,
      };
      const existing = await prisma.plaidTransaction.findFirst({ where: { transactionId: t.transaction_id }, select: { id: true } });
      if (existing) {
        await prisma.plaidTransaction.update({ where: { id: existing.id }, data: fields });
      } else {
        await prisma.plaidTransaction.create({
          data: { tenantId, accountId: t.account_id, transactionId: t.transaction_id, ...fields },
        });
      }
    }
    if (sync.removed.length) {
      await prisma.plaidTransaction.updateMany({
        where: { transactionId: { in: sync.removed } },
        data: { removedAt: new Date(), matchedClientInvoiceId: null },
      });
    }
    await prisma.plaidItem.update({
      where: { id: item.id },
      data: { cursor: sync.nextCursor || item.cursor, lastSyncedAt: new Date(), status: "active", error: null, errorCode: null },
    });
    await matchTenantDeposits();
    await matchTenantWithdrawals(tenantId);
    await afterPlaidSync(tenantId, sync.added);
    try {
      await autoLinkRecentReceipts();
    } catch (error) {
      // The sync itself succeeded; unlinked receipts stay suggestions in the inbox.
      logError({ route: "plaid sync (receipt links)", tenantId }, error);
    }
    return { added: sync.added.length, modified: sync.modified.length, removed: sync.removed.length };
  } catch (error) {
    if (!(error instanceof PlaidApiError)) throw error;
    await prisma.plaidItem.update({
      where: { id: item.id },
      data: { status: statusForPlaidError(error.code), error: error.message.slice(0, 500), errorCode: error.code },
    });
    await plaidItemFailed(item, error);
    return { added: 0, modified: 0, removed: 0, error: error.message };
  }
}

export async function syncTenantPlaidItems(tenantId: string) {
  const items = await prisma.plaidItem.findMany({ select: { itemId: true } });
  const results = [];
  for (const item of items) {
    try {
      results.push({ itemId: item.itemId, ...(await syncPlaidItem(tenantId, item.itemId)) });
    } catch (error) {
      logError({ route: "plaid sync", tenantId }, error);
      results.push({ itemId: item.itemId, error: "sync_failed" });
    }
  }
  return results;
}

/**
 * Records a suggested client invoice on unmatched deposits. Only the link is
 * written; invoices are never marked paid from bank data.
 */
export async function matchTenantDeposits(): Promise<number> {
  const since = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  const deposits = await prisma.plaidTransaction.findMany({
    where: {
      removedAt: null,
      matchedClientInvoiceId: null,
      amount: { lt: 0 },
      date: { gte: since },
      transactionId: { notIn: await dismissedDepositTransactionIds() },
    },
    select: { transactionId: true, amount: true, date: true },
  });
  if (deposits.length === 0) return 0;
  const invoices = await prisma.clientInvoice.findMany({
    where: { status: { in: ["sent", "overdue"] } },
    select: {
      id: true,
      totalCents: true,
      issuedAt: true,
      dueAt: true,
      payments: { select: { id: true, kind: true, amountCents: true, receivedAt: true, reversalOfPaymentId: true } },
    },
  });
  const alreadyMatched = new Set(
    (
      await prisma.plaidTransaction.findMany({
        where: { removedAt: null, matchedClientInvoiceId: { not: null } },
        select: { matchedClientInvoiceId: true },
      })
    ).map((t) => t.matchedClientInvoiceId as string),
  );
  const open = invoices
    .filter((invoice) => !alreadyMatched.has(invoice.id))
    .map((invoice) => ({
      id: invoice.id,
      outstandingCents: summarizeInvoicePayments(invoice.totalCents, invoice.payments).balanceCents,
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
    }));
  const matches = matchDepositsToInvoices(
    deposits.map((d) => ({ transactionId: d.transactionId, amount: d.amount.toNumber(), date: d.date })),
    open,
  );
  for (const [transactionId, invoiceId] of matches) {
    await prisma.plaidTransaction.updateMany({
      where: { transactionId, matchedClientInvoiceId: null },
      data: { matchedClientInvoiceId: invoiceId },
    });
  }
  return matches.size;
}

/**
 * Records a suggested vendor invoice on unmatched withdrawals, the mirror of
 * matchTenantDeposits for money out. When a match is unique, the matched
 * invoice's payment is also advanced to paid, the same way a producer
 * clicking "Mark paid" on the purchase-order page would. Pending and removed
 * transactions may still get a suggestion, but never advance a payment.
 */
export async function matchTenantWithdrawals(tenantId: string): Promise<number> {
  const since = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  const invoices = await prisma.vendorInvoice.findMany({
    select: {
      id: true,
      amountCents: true,
      invoiceDate: true,
      dueDate: true,
      paymentStatuses: { select: { state: true }, orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
  const openInvoices = invoices.filter((invoice) => {
    const state = invoice.paymentStatuses[0]?.state ?? "pending";
    return state !== "paid" && state !== "voided";
  });
  const openIds = new Set(openInvoices.map((invoice) => invoice.id));
  // A suggestion is only settled once its invoice is paid or voided. Until
  // then it is recomputed every sync, so a pending charge or an ambiguous
  // suggestion never holds an invoice away from the posted payment that
  // actually settles it.
  const withdrawals = (
    await prisma.plaidTransaction.findMany({
      where: { removedAt: null, amount: { gt: 0 }, date: { gte: since } },
      select: { transactionId: true, amount: true, date: true, name: true, pending: true, matchedVendorInvoiceId: true },
    })
  ).filter((w) => w.matchedVendorInvoiceId === null || openIds.has(w.matchedVendorInvoiceId));
  if (withdrawals.length === 0) return 0;
  // A withdrawal the producer already said is something else (personal,
  // ignored, a receipt's purchase, a crew bill's payment) is not a vendor
  // payment. One they only coded to a job can still be: the invoice then
  // takes its place on the books.
  const decided = new Set(
    (
      await prisma.plaidTransactionReview.findMany({
        where: {
          transactionId: { in: withdrawals.map((w) => w.transactionId) },
          OR: [{ paidCrewInvoiceId: { not: null } }, { disposition: { in: ["personal", "ignored", "receipt"] } }],
        },
        select: { transactionId: true },
      })
    ).map((r) => r.transactionId),
  );
  const candidates = withdrawals.filter((w) => !decided.has(w.transactionId));
  const open = openInvoices.map((invoice) => ({
    id: invoice.id,
    amountCents: invoice.amountCents,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
  }));
  const toCandidate = (w: (typeof withdrawals)[number]) => ({
    transactionId: w.transactionId,
    amount: w.amount.toNumber(),
    date: w.date,
  });
  // Posted payments are matched on their own, so a pending copy of the same
  // charge that Plaid has not yet removed cannot make a posted match look
  // ambiguous. Pending charges then only suggest invoices no posted payment
  // took, and never count as unique.
  const postedMatches = matchWithdrawalsToVendorInvoices(
    candidates.filter((w) => !w.pending).map(toCandidate),
    open,
  );
  const takenByPosted = new Set(postedMatches.map((match) => match.vendorInvoiceId));
  const pendingMatches = matchWithdrawalsToVendorInvoices(
    candidates.filter((w) => w.pending).map(toCandidate),
    open.filter((invoice) => !takenByPosted.has(invoice.id)),
  ).map((match) => ({ ...match, unique: false }));
  const matches = [...postedMatches, ...pendingMatches];
  const matchedIds = new Set(matches.map((match) => match.transactionId));
  for (const w of withdrawals) {
    if (w.matchedVendorInvoiceId !== null && !matchedIds.has(w.transactionId)) {
      await prisma.plaidTransaction.updateMany({
        where: { transactionId: w.transactionId },
        data: { matchedVendorInvoiceId: null },
      });
    }
  }
  const byTransactionId = new Map(withdrawals.map((w) => [w.transactionId, w]));
  for (const match of matches) {
    await prisma.plaidTransaction.updateMany({
      where: { transactionId: match.transactionId },
      data: { matchedVendorInvoiceId: match.vendorInvoiceId },
    });
    const withdrawal = byTransactionId.get(match.transactionId);
    if (!match.unique || !withdrawal || withdrawal.pending) continue;
    try {
      await advanceVendorInvoiceFromBankMatch(tenantId, {
        vendorInvoiceId: match.vendorInvoiceId,
        transactionId: withdrawal.transactionId,
        paidAt: withdrawal.date,
        transactionName: withdrawal.name,
      });
    } catch (error) {
      logError({ route: "matchTenantWithdrawals", tenantId }, error);
    }
  }
  return matches.length;
}

/**
 * Marks one vendor invoice paid from a matched bank withdrawal, the same
 * guarded transition app/api/vendor-invoices/[id]/payment-status/route.ts
 * runs for a producer clicking "Mark paid": scoped updateMany on the state
 * this call observed, the actualization ledger synced inside the same
 * transaction, and the actualization summary refresh plus paid-rate history
 * after commit. Skips silently when the transition is not allowed (already
 * paid, voided, or another writer got there first).
 */
async function advanceVendorInvoiceFromBankMatch(
  tenantId: string,
  {
    vendorInvoiceId,
    transactionId,
    paidAt,
    transactionName,
  }: { vendorInvoiceId: string; transactionId: string; paidAt: Date; transactionName: string },
): Promise<void> {
  const current = await prisma.vendorPaymentStatus.findFirst({
    where: { vendorInvoiceId },
    include: {
      vendorInvoice: {
        include: {
          purchaseOrder: { select: { projectId: true } },
          vendor: { select: { id: true, category: true, vendorCategory: { select: { name: true } } } },
        },
      },
    },
  });
  if (!current) return;
  if (!canTransitionVendorPayment(current.state, "paid")) return;

  const reference = `Bank: ${transactionName}`;
  let actualization: VendorInvoiceActualizationResult | null = null;
  let paidRateInput: Parameters<typeof recordPaidRate>[0] | null = null;
  let releasedProjectId: string | null = null;
  const updated = await prisma.$transaction(async (tx) => {
    const transitioned = await tx.vendorPaymentStatus.updateMany({
      where: { vendorInvoiceId, state: current.state },
      data: { state: "paid", paidAt, method: "bank", reference },
    });
    if (transitioned.count === 0) return null;
    const invoice = current.vendorInvoice;
    paidRateInput = {
      vendorId: invoice.vendorId,
      category: vendorRateCategory(invoice.vendor),
      rateCents: invoice.amountCents,
      currency: invoice.currency,
      paidAt,
      sourceInvoiceId: invoice.id,
    };
    await reconcileCommitmentLedgerEntry(
      {
        projectId: invoice.purchaseOrder.projectId,
        sourceType: "vendor_invoice",
        sourceId: vendorInvoiceId,
        lifecycleStage: "paid",
        label: `Vendor invoice ${invoice.invoiceNumber}`,
        amountCents: invoice.amountCents,
        currency: invoice.currency,
        dueDate: invoice.dueDate,
        paidAt,
      },
      "Vendor payment moved to paid by a matched bank transaction",
      tx,
    );
    actualization = await syncVendorInvoiceActualization(tx, { tenantId, vendorInvoiceId });
    releasedProjectId = await releaseCodedChargeToVendorInvoice(tx, transactionId);
    return true;
  });
  if (!updated) return;

  const released = releasedProjectId as string | null;
  if (released) {
    try {
      await refreshSummaries([released]);
    } catch (error) {
      logError({ route: "matchTenantWithdrawals (coded charge)", tenantId }, error);
    }
  }

  const synced = actualization as VendorInvoiceActualizationResult | null;
  if (synced) {
    try {
      await refreshVendorInvoiceActualizationSummary(tenantId, synced);
    } catch (error) {
      logError({ route: "matchTenantWithdrawals (actualization)", tenantId }, error);
    }
  }
  const rateInput = paidRateInput as Parameters<typeof recordPaidRate>[0] | null;
  if (rateInput) {
    try {
      await recordPaidRate(rateInput);
    } catch (error) {
      logError({ route: "matchTenantWithdrawals (paid-rate)", tenantId }, error);
    }
  }
}

/** Disconnects at Plaid first, then deletes the item, its accounts and transactions. */
export async function disconnectPlaidItem(itemId: string): Promise<boolean> {
  const item = await prisma.plaidItem.findFirst({ where: { itemId } });
  if (!item) return false;
  try {
    await removeItem(decryptAccessToken(item.accessTokenEncrypted));
  } catch (error) {
    // An item Plaid no longer knows is already gone there; delete it here too.
    if (!(error instanceof PlaidApiError && error.code === "ITEM_NOT_FOUND")) throw error;
  }
  await prisma.plaidItem.deleteMany({ where: { id: item.id } });
  return true;
}

export type PlaidStatusView = {
  configured: boolean;
  /** Set when the plan does not carry the bank feed, so the card says why nothing syncs. */
  planNotice: string | null;
  environment: "sandbox" | "production";
  items: {
    itemId: string;
    institutionName: string | null;
    status: string;
    error: string | null;
    lastSyncedAt: string | null;
    accounts: {
      accountId: string;
      name: string;
      mask: string | null;
      type: string | null;
      subtype: string | null;
      currentBalance: number | null;
      availableBalance: number | null;
      isoCurrency: string | null;
      balanceUpdatedAt: string | null;
    }[];
  }[];
  transactions: {
    transactionId: string;
    accountId: string;
    date: string;
    name: string;
    merchantName: string | null;
    amount: number;
    pending: boolean;
    category: string | null;
    matchedInvoice: { id: string; number: string } | null;
  }[];
};

export async function plaidStatus(): Promise<PlaidStatusView> {
  const environment = process.env.PLAID_ENV?.trim().toLowerCase() === "production" ? "production" : "sandbox";
  const items = await prisma.plaidItem.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      itemId: true,
      institutionName: true,
      status: true,
      error: true,
      lastSyncedAt: true,
      accounts: {
        orderBy: { name: "asc" },
        select: {
          accountId: true,
          name: true,
          mask: true,
          type: true,
          subtype: true,
          currentBalance: true,
          availableBalance: true,
          isoCurrency: true,
          balanceUpdatedAt: true,
        },
      },
    },
  });
  const transactions = await prisma.plaidTransaction.findMany({
    where: { removedAt: null },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 50,
    select: {
      transactionId: true,
      accountId: true,
      date: true,
      name: true,
      merchantName: true,
      amount: true,
      pending: true,
      category: true,
      matchedClientInvoiceId: true,
    },
  });
  const invoiceIds = [...new Set(transactions.map((t) => t.matchedClientInvoiceId).filter((id): id is string => Boolean(id)))];
  const invoices = invoiceIds.length
    ? await prisma.clientInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, number: true } })
    : [];
  const numbers = new Map(invoices.map((i) => [i.id, i.number]));
  const planNotice = (await tenantPlanAllows("bankFeed", requireTenant().tenantId)) ? null : planPausedMessage("bankFeed");
  return {
    configured: plaidConfigured(),
    planNotice,
    environment,
    items: items.map((item) => ({
      itemId: item.itemId,
      institutionName: item.institutionName,
      status: item.status,
      error: item.error,
      lastSyncedAt: item.lastSyncedAt?.toISOString() ?? null,
      accounts: item.accounts.map((a) => ({
        ...a,
        currentBalance: a.currentBalance?.toNumber() ?? null,
        availableBalance: a.availableBalance?.toNumber() ?? null,
        balanceUpdatedAt: a.balanceUpdatedAt?.toISOString() ?? null,
      })),
    })),
    transactions: transactions.map((t) => ({
      transactionId: t.transactionId,
      accountId: t.accountId,
      date: t.date.toISOString().slice(0, 10),
      name: t.name,
      merchantName: t.merchantName,
      amount: t.amount.toNumber(),
      pending: t.pending,
      category: t.category,
      matchedInvoice:
        t.matchedClientInvoiceId && numbers.has(t.matchedClientInvoiceId)
          ? { id: t.matchedClientInvoiceId, number: numbers.get(t.matchedClientInvoiceId) as string }
          : null,
    })),
  };
}

/** The JSON answer a route gives for a thrown Plaid error. Never a crash. */
export function plaidErrorResponse(error: unknown, route: string, fallback: string): Response {
  if (error instanceof PlanFeatureError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.httpStatus });
  }
  if (error instanceof PlanLimitError) {
    return Response.json({ error: error.message, code: "bank_limit" }, { status: error.httpStatus });
  }
  if (error instanceof PlaidNotConfiguredError) {
    return Response.json({ error: PLAID_NOT_CONFIGURED }, { status: 503 });
  }
  if (error instanceof PlaidApiError) {
    return Response.json({ error: error.message, code: error.code }, { status: 502 });
  }
  logError({ route }, error);
  return Response.json({ error: fallback }, { status: 500 });
}
