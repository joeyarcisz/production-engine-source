"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ProjectBankActivity } from "@/lib/plaid-finance-db";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { bankErrorMessage, formatBankDate, formatUsdCents } from "@/components/admin/finance/bank-fetch";

/**
 * Bank activity on a project's budget: charges coded to it from the Uncoded
 * bank spend inbox and deposits matched to its client invoices. Renders
 * nothing when the project has neither, so a workspace with no bank connected
 * sees no empty panel.
 */
/** Charges shown before "Show all", newest first. */
const PREVIEW = 5;

export default function ProjectBankActivityPanel({ projectId }: { projectId: string }) {
  const [activity, setActivity] = useState<ProjectBankActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Bumped after a change here, to load the panel again.
  const [version, setVersion] = useState(0);
  const [clearing, setClearing] = useState<string | null>(null);

  async function askForReceipt(transactionId: string) {
    setClearing(transactionId);
    setError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/card-charges`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear-no-receipt", transactionId }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The note could not be taken off."));
      setVersion((v) => v + 1);
    } catch (e) {
      // failure-honesty: silent because the panel renders this message in its role="alert" line
      setError(bankErrorMessage(e, "The note could not be taken off."));
    } finally {
      setClearing(null);
    }
  }

  useEffect(() => {
    let alive = true;
    fetch(`/api/finance/${projectId}/bank-activity`, { credentials: "include" })
      .then(async (res) => {
        // A member without the Money section is refused; the panel is simply not theirs.
        if (res.status === 403) return;
        if (!res.ok) throw new ApiMessageError(await readApiError(res, "Bank activity could not be loaded."));
        const body = (await res.json()) as ProjectBankActivity;
        if (alive) setActivity(body);
      })
      .catch((e) => {
        // failure-honesty: silent because the panel renders this message in its role="alert" line
        if (alive) setError(bankErrorMessage(e, "Bank activity could not be loaded."));
      });
    return () => {
      alive = false;
    };
  }, [projectId, version]);

  if (error) {
    return (
      <p role="alert" className="text-xs text-red-400">
        {error}
      </p>
    );
  }
  if (!activity || (activity.coded.length === 0 && activity.deposits.length === 0 && activity.withReceipt === 0)) return null;
  const charges = activity.coded.length + activity.withReceipt;
  const spent = activity.coded.reduce((sum, t) => sum + t.amountCents, 0);
  // A charge with a note saying why it has no receipt is settled, like one with its receipt.
  const noted = activity.coded.filter((t) => t.noReceiptNote).length;
  const unsettled = activity.coded.length - noted;

  return (
    <section className="space-y-3 border border-card-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">Bank activity</h3>
        <Link href="/app/financials/bank" className="text-[10px] uppercase tracking-widest text-muted hover:text-steel">
          Sort bank spending
        </Link>
      </div>
      {charges > 0 ? (
        <p className="text-sm text-chrome">
          {unsettled === 0 ? (
            <>
              Every bank charge on this project has its receipt
              {noted > 0 ? <> or a note saying why there is none</> : null}.
            </>
          ) : (
            <>
              <span className="tabular-nums text-steel">{activity.withReceipt}</span> of{" "}
              <span className="tabular-nums text-steel">{charges}</span> bank charges have their receipt
              {noted > 0 ? (
                <>
                  , and <span className="tabular-nums text-steel">{noted}</span> {noted === 1 ? "has" : "have"} a note saying why
                  there is none
                </>
              ) : null}
              .
              {activity.onSet ? (
                <>
                  {" "}
                  <Link href={`/app/on-set?project=${projectId}`} className="underline hover:text-steel">
                    Snap the rest on set
                  </Link>
                </>
              ) : null}
            </>
          )}
        </p>
      ) : null}
      {activity.coded.length > 0 ? (
        <div>
          <p className="text-xs text-muted">
            <span className="tabular-nums text-steel">{formatUsdCents(spent)}</span> from the bank across{" "}
            {activity.coded.length} charge{activity.coded.length === 1 ? "" : "s"} with no receipt, counted in actuals.
          </p>
          <ul className="mt-2 divide-y divide-card-border text-sm">
            {(showAll ? activity.coded : activity.coded.slice(0, PREVIEW)).map((t) => (
              <li key={t.transactionId} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 text-chrome">
                  <span className="block truncate">
                    {t.description}
                    {t.budgetLine ? <span className="text-muted">, {t.budgetLine}</span> : null}
                  </span>
                  {t.noReceiptNote ? (
                    <span className="block text-xs text-muted">
                      No receipt: {t.noReceiptNote}{" "}
                      <button
                        type="button"
                        onClick={() => void askForReceipt(t.transactionId)}
                        disabled={clearing === t.transactionId}
                        className="paper-bare p-0 underline hover:text-steel disabled:opacity-50"
                      >
                        {clearing === t.transactionId ? "Taking it off..." : "Ask for its receipt again"}
                      </button>
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs text-muted">{formatBankDate(t.date)}</span>
                <span className="w-20 shrink-0 text-right tabular-nums text-steel">{formatUsdCents(t.amountCents)}</span>
              </li>
            ))}
          </ul>
          {activity.coded.length > PREVIEW ? (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="paper-bare mt-2 p-0 text-[10px] uppercase tracking-widest text-muted hover:text-steel"
            >
              {showAll ? "Show fewer" : `Show all ${activity.coded.length}`}
            </button>
          ) : null}
        </div>
      ) : null}
      {activity.deposits.length > 0 ? (
        <div>
          <p className="text-xs text-muted">Deposits matched to this project&apos;s invoices</p>
          <ul className="mt-2 divide-y divide-card-border text-sm">
            {activity.deposits.map((t) => (
              <li key={t.transactionId} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 text-chrome">
                  {formatBankDate(t.date)}: {t.description}, for{" "}
                  <Link href={`/app/production/projects/${projectId}/invoicing/${t.invoiceId}`} className="underline">
                    {t.invoiceNumber || "an invoice"}
                  </Link>
                  <span className="text-muted">{t.recorded ? ", recorded as a payment" : ", not recorded yet"}</span>
                </span>
                <span className="shrink-0 tabular-nums text-steel">{formatUsdCents(t.amountCents)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
