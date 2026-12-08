"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatAdminDateTime } from "@/lib/dates";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";
import type { PlaidStatusView } from "@/lib/plaid";

const API = "/api/admin/integrations/plaid";
const LINK_SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";

type PlaidLinkHandler = { open: () => void; destroy: () => void };
type PlaidGlobal = {
  create: (config: {
    token: string;
    onSuccess: (publicToken: string) => void;
    onExit: (error: { display_message?: string | null; error_message?: string | null } | null) => void;
  }) => PlaidLinkHandler;
};

declare global {
  interface Window {
    Plaid?: PlaidGlobal;
  }
}

function loadPlaidLink(): Promise<PlaidGlobal> {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${LINK_SCRIPT}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => (window.Plaid ? resolve(window.Plaid) : reject(new Error("Plaid Link did not load."))));
    script.addEventListener("error", () => reject(new Error("Plaid Link could not be loaded.")));
    if (!existing) {
      script.src = LINK_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

function formatMoney(value: number | null, currency: string | null): string {
  if (value === null) return "Not reported";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(value);
}

async function fetchStatus(): Promise<{ status: PlaidStatusView } | { error: string }> {
  try {
    const res = await fetch(API);
    if (!res.ok) throw new ApiMessageError(await readApiError(res, "Bank feeds could not be loaded."));
    return { status: (await res.json()) as PlaidStatusView };
  } catch (e) {
    // failure-honesty: silent because the caller renders this message in the card's role="alert" line
    return { error: displayErrorMessage(e, "Bank feeds could not be loaded.") };
  }
}

/**
 * Bank feeds through Plaid: read-only balances and transactions. Server side
 * lives in lib/plaid.ts. A deposit that equals an open invoice's balance shows
 * the invoice it probably pays; the invoice itself is never marked paid here.
 */
export function PlaidBankCard() {
  const [status, setStatus] = useState<PlaidStatusView | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await fetchStatus();
    if ("status" in result) setStatus(result.status);
    else setError(result.error);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchStatus().then((result) => {
      if (!alive) return;
      if ("status" in result) setStatus(result.status);
      else setError(result.error);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function handleConnect() {
    setBusy("connect");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`${API}/link-token`, { method: "POST" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The bank connection could not be started."));
      const { linkToken } = (await res.json()) as { linkToken: string };
      const Plaid = await loadPlaidLink();
      const handler = Plaid.create({
        token: linkToken,
        onSuccess: (publicToken) => {
          void (async () => {
            try {
              const exchange = await fetch(`${API}/exchange`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ publicToken }),
              });
              if (!exchange.ok) throw new ApiMessageError(await readApiError(exchange, "The bank could not be connected."));
              setNotice("Bank connected. Accounts and transactions are loaded below.");
              await load();
            } catch (e) {
              setError(displayErrorMessage(e, "The bank could not be connected."));
            } finally {
              setBusy(null);
              handler.destroy();
            }
          })();
        },
        onExit: (exitError) => {
          if (exitError) setError(exitError.display_message || exitError.error_message || "The bank sign-in was closed before it finished.");
          setBusy(null);
          handler.destroy();
        },
      });
      handler.open();
    } catch (e) {
      setError(displayErrorMessage(e, "The bank connection could not be started."));
      setBusy(null);
    }
  }

  async function handleSync() {
    setBusy("sync");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`${API}/sync`, { method: "POST" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The bank feed could not be synced."));
      setNotice("Synced. Balances and transactions are up to date.");
      await load();
    } catch (e) {
      setError(displayErrorMessage(e, "The bank feed could not be synced."));
    } finally {
      setBusy(null);
    }
  }

  async function handleDisconnect(itemId: string, label: string) {
    if (!window.confirm(`Disconnect ${label}? Its accounts and transactions are removed from Production Engine.`)) return;
    setBusy(`remove:${itemId}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`${API}/${encodeURIComponent(itemId)}`, { method: "DELETE" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The bank could not be disconnected."));
      setNotice(`${label} disconnected.`);
      await load();
    } catch (e) {
      setError(displayErrorMessage(e, "The bank could not be disconnected."));
    } finally {
      setBusy(null);
    }
  }

  const accountNames = new Map(
    (status?.items ?? []).flatMap((item) => item.accounts.map((a) => [a.accountId, a.mask ? `${a.name} (${a.mask})` : a.name] as const)),
  );
  const buttonClass =
    "rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50";

  return (
    <section className="rounded-lg border border-card-border bg-card px-4 py-3" aria-labelledby="plaid-bank-heading">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="plaid-bank-heading" className="font-heading text-base text-steel">Bank feeds</h2>
          <p className="text-xs text-muted">
            Read-only Plaid feed for cash, spending to sort, and invoice and crew payments.{" "}
            <Link href="/app/financials/bank" className="underline hover:text-steel">
              Open Money, Bank
            </Link>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <button type="button" onClick={() => void handleConnect()} disabled={busy !== null || status?.configured === false} className={buttonClass}>
            {busy === "connect" ? "Connecting..." : "Connect bank"}
          </button>
          {status && status.items.length > 0 && (
            <button type="button" onClick={() => void handleSync()} disabled={busy !== null} className={buttonClass}>
              {busy === "sync" ? "Syncing..." : "Sync now"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>
      )}
      {notice && (
        <p role="status" className="mb-4 text-sm text-emerald-700">{notice}</p>
      )}
      {status?.planNotice && (
        <p role="status" className="mb-4 text-sm text-amber-700">{status.planNotice}</p>
      )}

      {status === null && !error ? (
        <p className="text-sm text-muted">Loading bank feeds...</p>
      ) : status && !status.configured ? (
        <p className="text-sm text-muted">
          Plaid is not configured for this deployment. Add PLAID_CLIENT_ID and PLAID_SECRET to turn on bank feeds.
        </p>
      ) : status && status.items.length === 0 ? (
        <p className="text-xs text-muted">No bank connected yet.</p>
      ) : status ? (
        <>
          <ul className="divide-y divide-card-border">
            {status.items.map((item, index) => {
              const label = item.institutionName ?? "Bank";
              return (
                <li key={item.itemId} className="py-1">
                  {/* One line: the bank, its toggles and Disconnect. An open
                      toggle moves to the end and takes a full row. */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-medium text-steel">{label}</span>
                    {status.environment === "sandbox" && (
                      <span className="rounded-full border border-card-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted">Sandbox</span>
                    )}
                    {item.status === "error" && (
                      <span className="rounded-full border border-red-700 px-2 py-0.5 text-[10px] uppercase tracking-wide text-red-700">Needs attention</span>
                    )}
                    <span className="text-xs text-muted">
                      {item.lastSyncedAt ? `Synced ${formatAdminDateTime(item.lastSyncedAt)}` : "Not synced yet"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect(item.itemId, label)}
                      disabled={busy !== null}
                      className="order-1 ml-auto rounded border border-[#7e2f2f]/50 px-3 py-1 text-xs font-medium text-[#7e2f2f] hover:bg-[#f3e4df] disabled:opacity-50"
                    >
                      {busy === `remove:${item.itemId}` ? "Disconnecting..." : "Disconnect"}
                    </button>
                  {item.accounts.length > 0 && (
                    <details className="open:order-2 open:basis-full">
                    <summary className="cursor-pointer text-xs text-steel">
                      Accounts ({item.accounts.length})
                    </summary>
                    <table className="mt-2 w-full text-left text-sm">
                      <thead>
                        <tr className="text-xs text-muted">
                          <th className="py-1 font-normal">Account</th>
                          <th className="py-1 text-right font-normal">Current balance</th>
                          <th className="py-1 text-right font-normal">Available balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {item.accounts.map((account) => (
                          <tr key={account.accountId} className="border-t border-card-border">
                            <td className="py-1.5 text-steel">
                              {account.name}
                              {account.mask && <span className="text-muted"> ending {account.mask}</span>}
                            </td>
                            <td className="py-1.5 text-right tabular-nums text-steel">{formatMoney(account.currentBalance, account.isoCurrency)}</td>
                            <td className="py-1.5 text-right tabular-nums text-steel">{formatMoney(account.availableBalance, account.isoCurrency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </details>
                  )}
                  {index === status.items.length - 1 && (
              <details className="open:order-3 open:basis-full">
              <summary className="cursor-pointer text-xs text-steel">
                Transactions ({status.transactions.length})
              </summary>
              {status.transactions.length === 0 ? (
                <p className="mt-2 text-sm text-muted">No transactions yet.</p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="text-xs text-muted">
                        <th className="py-1 font-normal">Date</th>
                        <th className="py-1 font-normal">Description</th>
                        <th className="py-1 font-normal">Account</th>
                        <th className="py-1 text-right font-normal">Money in</th>
                        <th className="py-1 text-right font-normal">Money out</th>
                      </tr>
                    </thead>
                    <tbody>
                      {status.transactions.map((t) => (
                        <tr key={t.transactionId} className="border-t border-card-border align-top">
                          <td className="py-1.5 whitespace-nowrap text-muted">{t.date}</td>
                          <td className="py-1.5 text-steel">
                            {t.merchantName || t.name}
                            {t.pending && (
                              <span className="ml-2 rounded-full border border-card-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted">Pending</span>
                            )}
                            {t.matchedInvoice && (
                              <span
                                className="ml-2 rounded-full border border-emerald-700 px-2 py-0.5 text-[10px] uppercase tracking-wide text-emerald-700"
                                title="This deposit equals the invoice's open balance. Record the payment on the invoice to mark it paid."
                              >
                                Matched invoice {t.matchedInvoice.number}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 text-muted">{accountNames.get(t.accountId) ?? ""}</td>
                          <td className="py-1.5 text-right tabular-nums text-emerald-700">{t.amount < 0 ? formatMoney(-t.amount, "USD") : ""}</td>
                          <td className="py-1.5 text-right tabular-nums text-steel">{t.amount > 0 ? formatMoney(t.amount, "USD") : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </details>
                  )}
                  </div>
                  {item.error && <p className="mt-1 text-xs text-red-700">{item.error}</p>}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
