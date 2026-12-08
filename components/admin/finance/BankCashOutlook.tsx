import Link from "next/link";
import type { BankCashPosition } from "@/lib/plaid-finance-db";
import type { OutlookItem } from "@/lib/plaid-finance";
import { formatBankDate, formatUsdCents } from "@/components/admin/finance/bank-fetch";

function syncedLabel(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Synced ${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `Synced ${days} day${days === 1 ? "" : "s"} ago`;
}

function ItemList({ items, empty }: { items: OutlookItem[]; empty: string }) {
  if (items.length === 0) return <p className="text-xs text-muted">{empty}</p>;
  return (
    <ul className="space-y-1 text-xs">
      {items.map((item) => (
        <li key={`${item.kind}:${item.id}`} className="flex justify-between gap-3">
          <span className="min-w-0 text-chrome">
            {item.label}
            <span className="text-muted">{item.dueAt ? `, due ${formatBankDate(item.dueAt.toISOString())}` : ", no due date"}</span>
          </span>
          <span className="shrink-0 tabular-nums text-steel">{formatUsdCents(item.cents)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Cash across connected bank accounts and a 30/60/90-day outlook, with every
 * input listed so the number can be explained. Server component: the caller
 * loads the position (lib/plaid-finance-db.ts loadBankCashPosition).
 */
export default function BankCashOutlook({ position, showDetailLink = false }: { position: BankCashPosition; showDetailLink?: boolean }) {
  if (!position.connected) return null;
  const counted = position.accounts.filter((a) => a.counted);
  const horizons = position.outlook.horizons;
  const last = horizons.at(-1);
  const flat = horizons.every((h) => h.incomingCents === 0 && h.outgoingCents === 0);
  return (
    <section className="space-y-5 border-y border-card-border py-6">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Cash in the bank
          </p>
          <p className="mt-1 font-[family-name:var(--font-heading)] text-4xl font-bold tabular-nums text-steel">
            {formatUsdCents(position.availableCents)}
          </p>
          <p className="mt-1 text-xs text-muted">
            {counted.length} account{counted.length === 1 ? "" : "s"}. {syncedLabel(position.lastSyncedAt)}.
          </p>
        </div>
        {showDetailLink ? (
          <Link href="/app/financials/bank" className="text-[10px] uppercase tracking-widest text-muted hover:text-steel">
            Open bank
          </Link>
        ) : null}
      </div>

      {last ? (
        flat ? (
          <p className="text-sm text-chrome">Nothing is owed to you or by you in the next {last.days} days, so cash holds steady.</p>
        ) : (
          <div>
            <p className="text-sm text-chrome">
              In {last.days} days you should have{" "}
              <span className={`tabular-nums ${last.projectedCents < 0 ? "text-red-600" : "text-steel"}`}>
                {formatUsdCents(last.projectedCents)}
              </span>
              : {formatUsdCents(last.incomingCents)} coming in, {formatUsdCents(last.outgoingCents)} going out.
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
              {horizons.map((h) => (
                <div key={h.days}>
                  <dt className="text-[10px] uppercase tracking-widest text-muted">{h.days} days</dt>
                  <dd className={`tabular-nums text-sm ${h.projectedCents < 0 ? "text-red-600" : "text-steel"}`}>
                    {formatUsdCents(h.projectedCents)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )
      ) : null}

      {position.belowThreshold && position.lowBalanceThresholdCents !== null ? (
        <p role="status" className="border border-amber-500/40 px-3 py-2 text-sm text-amber-700">
          Cash is below your {formatUsdCents(position.lowBalanceThresholdCents)} warning level.
        </p>
      ) : null}
      {position.needsAttention.length > 0 ? (
        <p role="status" className="border border-amber-500/40 px-3 py-2 text-sm text-amber-700">
          {position.needsAttention.map((i) => i.institutionName ?? "A bank").join(", ")}{" "}
          {position.needsAttention.length === 1 ? "needs" : "need"} to be reconnected before the balance is current.
        </p>
      ) : null}

      <details className="paper-disclosure">
        <summary className="cursor-pointer text-[10px] uppercase tracking-widest text-muted">
          How this is worked out
        </summary>
        <div className="mt-3 grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-[10px] uppercase tracking-widest text-muted">Bank accounts</h3>
            <ul className="space-y-1 text-xs">
              {position.accounts.map((a, i) => (
                <li key={`${a.name}-${a.mask}-${i}`} className="flex justify-between gap-3">
                  <span className="text-chrome">
                    {a.institution ? `${a.institution}, ` : ""}
                    {a.name}
                    {a.mask ? ` (${a.mask})` : ""}
                    {a.counted ? "" : <span className="text-muted">, not counted: {a.type ?? "not a bank account"}</span>}
                  </span>
                  <span className="tabular-nums text-steel">{formatUsdCents(a.cashCents)}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">
              Uses the available balance when the bank reports one, otherwise the current balance. Credit cards and loans
              are listed but not counted.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="text-[10px] uppercase tracking-widest text-muted">Clients owe you (next 90 days)</h3>
            <ItemList items={position.outlook.horizons.at(-1)?.incoming ?? []} empty="No open client invoices due." />
            {position.outlook.undatedIncoming.length > 0 ? (
              <>
                <h3 className="pt-2 text-[10px] uppercase tracking-widest text-muted">Owed with no due date (not counted)</h3>
                <ItemList items={position.outlook.undatedIncoming} empty="" />
              </>
            ) : null}
            <h3 className="pt-2 text-[10px] uppercase tracking-widest text-muted">You owe (next 90 days)</h3>
            <ItemList items={position.outlook.horizons.at(-1)?.outgoing ?? []} empty="No unpaid crew or vendor bills." />
            <p className="text-xs text-muted">
              Overdue invoices and bills count now. Crew bills have no due date, so they count from today.
            </p>
          </div>
        </div>
      </details>
    </section>
  );
}
