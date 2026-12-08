"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CrewBillSuggestion } from "@/lib/plaid-finance-db";
import {
  bankButtonClasses,
  bankErrorMessage,
  bankFetch,
  bankHeadingClasses,
  bankQuietButtonClasses,
  formatBankDate,
  formatUsdCents,
} from "@/components/admin/finance/bank-fetch";

/**
 * Withdrawals from the connected bank that equal an unpaid crew bill. An
 * unambiguous match gets Mark paid, which runs the same guarded transition as
 * marking the bill paid by hand, dated the day the bank shows. When more than
 * one bill or payment fits, it stays a suggestion.
 */
export default function CrewBillBankSuggestions({
  suggestions,
  canMarkPaid,
}: {
  suggestions: CrewBillSuggestion[];
  canMarkPaid: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (suggestions.length === 0) return null;

  async function act(s: CrewBillSuggestion, kind: "pay" | "dismiss") {
    const key = `${s.crewInvoiceId}:${s.transactionId}:${kind}`;
    setBusy(key);
    setError(null);
    try {
      await bankFetch(`/api/crew-invoices/${s.crewInvoiceId}/bank-payment`, kind === "pay" ? "POST" : "DELETE", {
        transactionId: s.transactionId,
      });
      router.refresh();
    } catch (e) {
      setError(bankErrorMessage(e, kind === "pay" ? "The crew bill could not be marked paid." : "The suggestion could not be dismissed."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 border border-card-border bg-card p-4 sm:p-5">
      <div>
        <h2 className={bankHeadingClasses}>Paid from the bank?</h2>
        <p className="mt-1 text-xs text-muted">Withdrawals for exactly a bill&apos;s amount, after the bill came in.</p>
      </div>
      <ul className="divide-y divide-card-border border-y border-card-border">
        {suggestions.map((s) => (
          <li key={`${s.crewInvoiceId}:${s.transactionId}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 text-sm">
              <p className="text-steel">
                {s.crewMemberName}
                {s.projectName ? `, ${s.projectName}` : ""}: {formatUsdCents(s.amountCents)}
              </p>
              <p className="text-xs text-muted">
                {s.description}, {formatBankDate(s.date)}
                {s.unique ? "" : ". Several bills fit this amount; check which one it paid."}
              </p>
            </div>
            {canMarkPaid ? (
              <div className="flex items-center gap-2">
                {s.unique ? (
                  <button type="button" className={bankButtonClasses} disabled={busy !== null} onClick={() => act(s, "pay")}>
                    {busy === `${s.crewInvoiceId}:${s.transactionId}:pay` ? "Marking" : "Mark paid"}
                  </button>
                ) : null}
                <button type="button" className={bankQuietButtonClasses} disabled={busy !== null} onClick={() => act(s, "dismiss")}>
                  Not this bill
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
    </section>
  );
}
