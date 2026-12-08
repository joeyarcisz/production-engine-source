"use client";

import { useState } from "react";
import type { CreditSummary } from "@/lib/billing/credit-summary";

export interface AiCreditsCardProps {
  summary: CreditSummary;
  /** Only the workspace owner can buy credits. */
  canManage: boolean;
  /** Result of the Stripe Checkout return, read from the page's search params. */
  checkoutResult?: "success" | "canceled" | null;
}

function formatCredits(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** "2026-11-30" as "November 30". The date is already the customer's last full day. */
function formatLastDay(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatSigned(value: number): string {
  const sign = value < 0 ? "-" : "+";
  return `${sign}${formatCredits(Math.abs(value))}`;
}

export default function AiCreditsCard({ summary, canManage, checkoutResult }: AiCreditsCardProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy(packId: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/stripe/credit-packs", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({ packId }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !body.url) throw new Error(body.error || "Checkout could not be opened.");
      window.location.assign(body.url);
    } catch (buyError) {
      setError(buyError instanceof Error ? buyError.message : "Checkout could not be opened.");
      setPending(false);
    }
  }

  return (
    <div className="border border-card-border bg-card p-5" aria-label="AI credits">
      {checkoutResult === "success" ? (
        <p className="mb-4 text-sm text-chrome" role="status">
          Payment received. Your credits appear here once Stripe confirms the payment, usually within a minute.
        </p>
      ) : null}
      {checkoutResult === "canceled" ? (
        <p className="mb-4 text-sm text-chrome" role="status">
          Checkout canceled. Nothing was charged.
        </p>
      ) : null}
      {summary.pausedByDispute ? (
        <p className="mb-4 text-sm text-red-300" role="alert">
          AI is paused while a payment on this workspace is disputed.
        </p>
      ) : null}

      <p className="text-[10px] font-semibold uppercase text-muted">AI credits</p>
      <p className="mt-1 text-sm font-semibold uppercase text-steel">
        {formatCredits(summary.balanceCredits)} credits
      </p>
      <p className="mt-2 text-xs text-muted">One credit is $1 of AI.</p>

      {summary.includedCreditsPerMonth != null ? (
        <p className="mt-4 text-sm text-chrome">
          Your plan adds {formatCredits(summary.includedCreditsPerMonth)} credits each month when its payment clears.
          Plan credits are used first and expire at the end of the following month. Credits you buy never expire.
        </p>
      ) : null}
      {summary.soonestExpiry ? (
        <p className="mt-2 text-sm text-chrome">
          {formatCredits(summary.soonestExpiry.credits)} plan credits expire after{" "}
          {formatLastDay(summary.soonestExpiry.lastDay)}.
        </p>
      ) : null}
      {summary.compBudgetUsd != null ? (
        <p className="mt-4 text-sm text-chrome">
          Production Engine covers up to ${formatCredits(summary.compBudgetUsd)} of AI here every 30 days, used before your credits.
        </p>
      ) : null}

      {!canManage ? (
        <p className="mt-5 text-xs text-muted">Only the workspace owner can buy credits.</p>
      ) : summary.canBuy ? (
        <div className="mt-5">
          <div className="flex flex-wrap gap-3">
            {summary.packs.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => buy(pack.id)}
                disabled={pending}
                className="border border-steel px-4 py-2 text-xs font-semibold uppercase text-steel hover:bg-steel hover:text-black disabled:opacity-60"
              >
                {formatCredits(pack.credits)} credits for ${Math.round(pack.priceCents / 100)}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">{summary.packTerms}</p>
        </div>
      ) : (
        <p className="mt-5 text-xs text-muted">{summary.cannotBuyReason}</p>
      )}
      {error ? <p className="mt-4 text-sm text-red-300" role="alert">{error}</p> : null}

      <div className="mt-6">
        <p className="text-[10px] font-semibold uppercase text-muted">Recent activity</p>
        {summary.recent.length === 0 ? (
          <p className="mt-2 text-sm text-chrome">No credit activity yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-card-border">
            {summary.recent.map((row) => (
              <li key={row.id} className="flex items-baseline justify-between gap-4 py-2 text-sm text-chrome">
                <span>
                  {row.label}
                  <span className="ml-2 text-xs text-muted">{row.createdAt.slice(0, 10)}</span>
                </span>
                <span className="font-semibold tabular-nums">{formatSigned(row.credits)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
