"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatInvoiceCents } from "@/lib/invoice-display";
import { MONEY_INPUT_PROPS, parseMoneyToCents } from "@/lib/money-input";

const PAYMENT_METHODS = [
  ["ACH", "ACH"],
  ["WIRE", "Wire"],
  ["CHECK", "Check"],
  ["CARD", "Card"],
  ["ZELLE", "Zelle"],
  ["PAYPAL", "PayPal"],
  ["VENMO", "Venmo"],
  ["PAYPAL_VENMO", "PayPal / Venmo"],
  ["OTHER", "Other"],
] as const;

function localDateTimeValue(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function InvoicePaymentForm({
  projectId,
  invoiceId,
  balanceCents,
  currency,
}: {
  projectId: string;
  invoiceId: string;
  balanceCents: number;
  currency: string;
}) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [receivedAt, setReceivedAt] = useState(localDateTimeValue);
  const [method, setMethod] = useState("ACH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lastAttempt = useRef<{ fingerprint: string; key: string } | null>(null);

  if (balanceCents <= 0) return null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountCents = parseMoneyToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    if (amountCents > balanceCents) {
      setError(
        `Payment cannot exceed the ${formatInvoiceCents(balanceCents, currency)} balance.`,
      );
      return;
    }
    const receivedDate = new Date(receivedAt);
    if (!Number.isFinite(receivedDate.getTime())) {
      setError("Enter a valid received date and time.");
      return;
    }
    const payload = {
      amountCents,
      receivedAt: receivedDate.toISOString(),
      method,
      reference: reference.trim() || null,
      note: note.trim() || null,
    };
    const fingerprint = JSON.stringify(payload);
    const key =
      lastAttempt.current?.fingerprint === fingerprint
        ? lastAttempt.current.key
        : crypto.randomUUID();
    lastAttempt.current = { fingerprint, key };

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/invoices/${invoiceId}/payments`,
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
        setError(body.error ?? "The payment could not be recorded.");
        return;
      }
      lastAttempt.current = null;
      setAmount("");
      setReference("");
      setNote("");
      setNotice("Payment recorded.");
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
    <section className="space-y-3 border border-card-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
          Record payment
        </h2>
        <p className="mt-1 text-xs text-muted">
          Record money received elsewhere. Production Engine does not move money.
        </p>
      </div>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted">
          Amount
          <input
            {...MONEY_INPUT_PROPS}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            min="0.01"
            max={(balanceCents / 100).toFixed(2)}
            required
            placeholder={(balanceCents / 100).toFixed(2)}
            className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm tabular-nums text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          />
        </label>
        <label className="text-xs text-muted">
          Received
          <input
            type="datetime-local"
            value={receivedAt}
            onChange={(event) => setReceivedAt(event.target.value)}
            required
            className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          />
        </label>
        <label className="text-xs text-muted">
          Method
          <select
            value={method}
            onChange={(event) => setMethod(event.target.value)}
            className="mt-1 w-full border border-card-border bg-card px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          >
            {PAYMENT_METHODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          Bank or transaction reference
          <input
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            maxLength={500}
            className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          />
        </label>
        <label className="text-xs text-muted sm:col-span-2">
          Internal note
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={5000}
            rows={2}
            className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="min-h-10 bg-steel px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Recording payment..." : "Record payment"}
          </button>
          <span className="text-xs text-muted">
            Balance {formatInvoiceCents(balanceCents, currency)}
          </span>
        </div>
      </form>
      {error ? <p role="alert" className="text-xs text-red-400">{error}</p> : null}
      {notice ? <p role="status" className="text-xs text-green-400">{notice}</p> : null}
    </section>
  );
}
