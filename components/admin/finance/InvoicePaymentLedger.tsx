"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { formatInvoiceCents } from "@/lib/invoice-display";
import { revealField } from "@/lib/reveal-field";

export type InvoicePaymentLedgerItem = {
  id: string;
  kind: "RECEIPT" | "REVERSAL";
  amountCents: number;
  receivedAtIso: string;
  method: string;
  reference: string | null;
  note: string | null;
  reversalOfPaymentId: string | null;
};

const REVERSED_AT_FIELD_ID = "payment-reversal-at";
const REASON_FIELD_ID = "payment-reversal-reason";

function localDateTimeValue(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function InvoicePaymentLedger({
  projectId,
  invoiceId,
  payments,
  currency,
  timeZone,
}: {
  projectId: string;
  invoiceId: string;
  payments: InvoicePaymentLedgerItem[];
  currency: string;
  timeZone: string;
}) {
  const router = useRouter();
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [reversedAt, setReversedAt] = useState(localDateTimeValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAttempts = useRef(new Map<string, { fingerprint: string; key: string }>());
  const reversedIds = useMemo(
    () =>
      new Set(
        payments
          .filter((payment) => payment.kind === "REVERSAL")
          .map((payment) => payment.reversalOfPaymentId)
          .filter((id): id is string => Boolean(id)),
      ),
    [payments],
  );

  async function reverse(paymentId: string) {
    const reversalDate = new Date(reversedAt);
    // These two fields carry `required`, but the panel is not a <form>, so
    // nothing invokes constraint validation and the browser will not focus
    // either of them. Do it here, or the button reads as dead.
    if (!reason.trim()) {
      setError("Enter the reason for the reversal.");
      revealField(document.getElementById(REASON_FIELD_ID));
      return;
    }
    if (!Number.isFinite(reversalDate.getTime())) {
      setError("Enter a valid reversal date and time.");
      revealField(document.getElementById(REVERSED_AT_FIELD_ID));
      return;
    }
    const payload = {
      reversedAt: reversalDate.toISOString(),
      reason: reason.trim(),
    };
    const fingerprint = JSON.stringify(payload);
    const prior = lastAttempts.current.get(paymentId);
    const key = prior?.fingerprint === fingerprint ? prior.key : crypto.randomUUID();
    lastAttempts.current.set(paymentId, { fingerprint, key });
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/invoices/${invoiceId}/payments/${paymentId}/reverse`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          credentials: "include",
          body: JSON.stringify(payload),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "The payment could not be reversed.");
        return;
      }
      lastAttempts.current.delete(paymentId);
      setReversingId(null);
      setReason("");
      router.refresh();
    } catch {
      setError(
        "The server could not be reached. Retry without changing the form; the same request key will be reused.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Payment history
        </h2>
        <p className="mt-1 text-xs text-muted">
          Receipts and corrections stay here as append-only evidence.
        </p>
      </div>
      {payments.length === 0 ? (
        <div className="border border-card-border px-4 py-5">
          <EmptyState
            title="No payments recorded."
            detail="A receipt is entered against this invoice with the Record payment form above, which appears once the invoice leaves draft. Every receipt and every reversal stays here permanently, and the balance due is read from this list."
          />
        </div>
      ) : (
        <ol className="divide-y divide-card-border border-y border-card-border">
          {payments.map((payment) => {
            const reversed = payment.kind === "RECEIPT" && reversedIds.has(payment.id);
            return (
              <li key={payment.id} className="space-y-3 py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm text-steel">
                        {payment.kind === "REVERSAL" ? "Payment reversal" : "Payment receipt"}
                      </span>
                      {reversed ? (
                        <span className="border border-card-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted">
                          Reversed
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {new Date(payment.receivedAtIso).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone,
                      })} {" · "}{payment.method.replaceAll("_", " ")}
                    </p>
                    {payment.reference ? (
                      <p className="mt-1 text-xs text-chrome">Reference: {payment.reference}</p>
                    ) : null}
                    {payment.note ? (
                      <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{payment.note}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 sm:justify-end">
                    <span className={`tabular-nums text-sm ${payment.kind === "REVERSAL" ? "text-red-400" : "text-green-400"}`}>
                      {payment.kind === "REVERSAL" ? "-" : ""}
                      {formatInvoiceCents(payment.amountCents, currency)}
                    </span>
                    {payment.kind === "RECEIPT" && !reversed ? (
                      <button
                        type="button"
                        onClick={() => {
                          setReversingId(payment.id);
                          setReason("");
                          setReversedAt(localDateTimeValue());
                          setError(null);
                        }}
                        className="text-[10px] uppercase tracking-widest text-muted hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
                      >
                        Reverse
                      </button>
                    ) : null}
                  </div>
                </div>
                {reversingId === payment.id ? (
                  <div className="grid gap-3 border-l-2 border-card-border pl-3 sm:grid-cols-2">
                    <label className="text-xs text-muted">
                      Reversed
                      <input
                        id={REVERSED_AT_FIELD_ID}
                        type="datetime-local"
                        value={reversedAt}
                        onChange={(event) => setReversedAt(event.target.value)}
                        required
                        className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
                      />
                    </label>
                    <label className="text-xs text-muted">
                      Reason
                      <input
                        id={REASON_FIELD_ID}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        maxLength={5000}
                        required
                        className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
                      />
                    </label>
                    <div className="flex flex-wrap gap-2 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => reverse(payment.id)}
                        disabled={busy}
                        className="min-h-10 border border-red-400 px-3 py-2 text-[10px] uppercase tracking-widest text-red-400 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busy ? "Reversing..." : "Record full reversal"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReversingId(null);
                          setError(null);
                        }}
                        disabled={busy}
                        className="min-h-10 px-3 py-2 text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                    {error ? (
                      <p role="alert" className="text-xs text-red-400 sm:col-span-2">
                        {error}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
