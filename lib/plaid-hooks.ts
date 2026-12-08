/**
 * What lib/plaid.ts calls around a sync, kept here so the sync itself stays a
 * few hook lines: bank alerts (large deposit, low balance, connection needs
 * attention), the webhook URL handed to Link, and the deposits a producer
 * told the matcher to stop suggesting. Alerts are queued with the same
 * outbox as every other event (lib/webhooks.ts) and never throw into a sync.
 */
import { prisma } from "@/lib/prisma";
import { enqueueWebhookEventSafely, formatUsd } from "@/lib/webhooks";
import { accountCashCents, countsAsCash } from "@/lib/plaid-finance";
import { logError } from "@/lib/logger";

/** Plaid error codes that the person at the bank has to fix by signing in again. */
export const PLAID_RECONNECT_CODES = new Set([
  "ITEM_LOGIN_REQUIRED",
  "PENDING_EXPIRATION",
  "PENDING_DISCONNECT",
  "ITEM_LOCKED",
  "INVALID_CREDENTIALS",
  "INVALID_MFA",
  "USER_SETUP_REQUIRED",
  "ACCESS_NOT_GRANTED",
  "NO_ACCOUNTS",
]);

export function statusForPlaidError(code: string | null | undefined): "login_required" | "error" {
  return code && PLAID_RECONNECT_CODES.has(code) ? "login_required" : "error";
}

/**
 * Where Plaid should send webhooks for this workspace. The tenant id rides in
 * the query so the endpoint can scope its lookup without an unscoped read;
 * the body is still only trusted after its signature is verified. Null when
 * no public origin is configured, in which case the six-hourly cron is the
 * only sync.
 */
export function plaidWebhookUrl(tenantId: string): string | null {
  const explicit = process.env.PLAID_WEBHOOK_URL?.trim();
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const base = explicit || (origin ? `${origin.replace(/\/+$/, "")}/api/webhooks/plaid` : "");
  if (!base || !/^https:\/\//.test(base)) return null;
  const url = new URL(base);
  url.searchParams.set("t", tenantId);
  return url.toString();
}

/** Deposits whose invoice suggestion was dismissed; the matcher skips them. */
export async function dismissedDepositTransactionIds(): Promise<string[]> {
  const rows = await prisma.plaidTransactionReview.findMany({
    where: { dismissedClientInvoiceIds: { isEmpty: false } },
    select: { transactionId: true },
  });
  return rows.map((row) => row.transactionId);
}

/** Queues bank_connection_needs_attention when an item goes from healthy to broken. */
export async function plaidItemFailed(
  item: { itemId: string; institutionName: string | null; status: string },
  error: { message: string; code: string | null },
): Promise<void> {
  if (item.status !== "active") return;
  const bank = item.institutionName ?? "A connected bank";
  const reconnect = statusForPlaidError(error.code) === "login_required";
  await enqueueWebhookEventSafely("bank_connection_needs_attention", {
    summary: reconnect
      ? `${bank} needs you to sign in again before the bank feed can update. Reconnect it under Money, Bank.`
      : `${bank} stopped updating: ${error.message}`,
    data: { itemId: item.itemId, institutionName: item.institutionName, errorCode: error.code, reconnect },
  });
}

type AddedTransaction = { transaction_id: string; amount: number; date: string; name: string; merchant_name?: string | null; pending: boolean };

/**
 * After a sync: bank_deposit_received for each new deposit at or above the
 * workspace's large-deposit level, and bank_low_balance once per dip below
 * the low-balance level (cleared when cash climbs back over it).
 */
export async function afterPlaidSync(tenantId: string, added: readonly AddedTransaction[]): Promise<void> {
  try {
    const settings = await prisma.plaidFinanceSettings.findFirst();
    if (!settings) return;
    const large = settings.largeDepositThresholdCents;
    if (large && large > 0) {
      for (const t of added) {
        if (t.pending || !(t.amount < 0)) continue;
        const cents = Math.round(-t.amount * 100);
        if (cents < large) continue;
        await enqueueWebhookEventSafely("bank_deposit_received", {
          summary: `Deposit of ${formatUsd(cents)} landed on ${t.date}: ${t.merchant_name || t.name}`,
          data: { transactionId: t.transaction_id, amountCents: cents, date: t.date, name: t.name },
        });
      }
    }
    const low = settings.lowBalanceThresholdCents;
    if (low === null || low === undefined) return;
    const accounts = await prisma.plaidAccount.findMany({
      select: { type: true, availableBalance: true, currentBalance: true },
    });
    const cashCents = accounts
      .filter((a) => countsAsCash(a.type))
      .reduce(
        (sum, a) =>
          sum +
          accountCashCents({
            availableBalance: a.availableBalance?.toNumber() ?? null,
            currentBalance: a.currentBalance?.toNumber() ?? null,
          }),
        0,
      );
    if (cashCents < low && !settings.lowBalanceAlertedAt) {
      await enqueueWebhookEventSafely("bank_low_balance", {
        summary: `Cash across connected bank accounts is ${formatUsd(cashCents)}, below your ${formatUsd(low)} warning level.`,
        data: { availableCents: cashCents, thresholdCents: low },
      });
      await prisma.plaidFinanceSettings.update({ where: { id: settings.id }, data: { lowBalanceAlertedAt: new Date() } });
    } else if (cashCents >= low && settings.lowBalanceAlertedAt) {
      await prisma.plaidFinanceSettings.update({ where: { id: settings.id }, data: { lowBalanceAlertedAt: null } });
    }
  } catch (error) {
    // failure-honesty: logged, not thrown. The sync already stored the bank's
    // data; a missed alert must not report the sync itself as failed.
    logError({ route: "plaid afterSync alerts", tenantId }, error);
  }
}
