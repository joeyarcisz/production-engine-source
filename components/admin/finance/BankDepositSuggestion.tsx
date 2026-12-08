"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DepositSuggestion } from "@/lib/plaid-finance-db";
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
 * A deposit in the connected bank that equals this invoice's balance. Record
 * payment goes through the invoice's own payment path with the bank date;
 * nothing is recorded until someone clicks.
 */
export default function BankDepositSuggestion({
  projectId,
  invoiceId,
  suggestion,
}: {
  projectId: string;
  invoiceId: string;
  suggestion: DepositSuggestion;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"record" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/production/projects/${projectId}/invoices/${invoiceId}/bank-deposit`;
  const when = formatBankDate(suggestion.date);
  const amount = formatUsdCents(suggestion.amountCents);

  if (suggestion.recordedPaymentId) {
    return (
      <section className="border-y border-card-border py-3 text-sm text-chrome">
        Recorded from the bank: deposit on {when} for {amount}.
      </section>
    );
  }

  async function act(kind: "record" | "dismiss") {
    setBusy(kind);
    setError(null);
    try {
      await bankFetch(url, kind === "record" ? "POST" : "DELETE", { transactionId: suggestion.transactionId });
      router.refresh();
    } catch (e) {
      setError(bankErrorMessage(e, kind === "record" ? "The payment could not be recorded." : "The suggestion could not be dismissed."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 border border-card-border bg-card p-4 sm:p-5">
      <h2 className={bankHeadingClasses}>Paid by bank deposit?</h2>
      <p className="text-sm text-steel">
        {amount} arrived on {when}: {suggestion.description}
        {suggestion.accountName ? <span className="text-muted">, into {suggestion.accountName}</span> : null}.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={bankButtonClasses} disabled={busy !== null} onClick={() => act("record")}>
          {busy === "record" ? "Recording" : "Record payment"}
        </button>
        <button type="button" className={bankQuietButtonClasses} disabled={busy !== null} onClick={() => act("dismiss")}>
          Not this invoice
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : null}
    </section>
  );
}
