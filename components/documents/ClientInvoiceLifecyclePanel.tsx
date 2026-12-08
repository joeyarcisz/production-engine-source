"use client";

import { useState } from "react";

/**
 * Billing-status controls for a client-invoice Document. Shows whether the
 * invoice has been issued (billed) and paid (collected), derived from the
 * revenue ledger, and lets the producer move it through the lifecycle. Issuing
 * also happens automatically on QuickBooks mirror and payment is reconciled
 * nightly from QuickBooks, so these are deliberate overrides / manual-billing
 * fallbacks, not the only path. Zero modals; one compact card.
 */

export interface InvoiceLedgerStatus {
  issued: boolean;
  issuedAt: string | null;
  paid: boolean;
  paidAt: string | null;
  invoicedCents: number;
  paidCents: number;
}

type Action = "mark_sent" | "mark_paid" | "mark_unpaid";

function formatDollars(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  return `${sign}$${Math.abs(dollars).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

export default function ClientInvoiceLifecyclePanel({
  documentId,
  docStatus,
  initialStatus,
  onChanged,
}: {
  documentId: string;
  docStatus: string;
  initialStatus?: InvoiceLedgerStatus;
  onChanged?: () => void | Promise<void>;
}) {
  const [status, setStatus] = useState<InvoiceLedgerStatus>(
    initialStatus ?? {
      issued: false,
      issuedAt: null,
      paid: false,
      paidAt: null,
      invoicedCents: 0,
      paidCents: 0,
    },
  );
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancelled = docStatus === "CANCELLED" || docStatus === "EXPIRED";

  async function run(action: Action) {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/invoice-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: InvoiceLedgerStatus;
        error?: string;
      };
      if (!res.ok || !data.status) {
        setError(data.error || "Could not update the billing status.");
        return;
      }
      setStatus(data.status);
      if (onChanged) await onChanged();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  // One line of prose, not a row of coloured chips. A chip saying ISSUED in
  // lavender beside one saying PAID in mint made the reader decode a legend to
  // learn something a sentence states outright, and neither told them what to
  // do next.
  const billingSentence = cancelled
    ? "Cancelled. Nothing is billed and nothing is owed."
    : status.issued
      ? `Issued ${formatDollars(status.invoicedCents)}${
          status.issuedAt ? ` on ${formatDate(status.issuedAt)}` : ""
        }. ${
          status.paid
            ? `Paid${status.paidAt ? ` ${formatDate(status.paidAt)}` : ""}.`
            : "Awaiting payment."
        }`
      : "Not issued yet, so it counts as nothing billed and nothing owed.";

  const action: { label: string; busyLabel: string; run: Action } | null = cancelled
    ? null
    : !status.issued
      ? { label: "Mark as sent", busyLabel: "Marking…", run: "mark_sent" }
      : !status.paid
        ? { label: "Mark as paid", busyLabel: "Marking…", run: "mark_paid" }
        : { label: "Mark as unpaid", busyLabel: "Updating…", run: "mark_unpaid" };

  return (
    <div className="flex flex-col gap-2 border-b border-card-border/60 px-4 py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-4">
      <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted sm:w-28 sm:shrink-0">
        Billing
      </p>
      <div className="min-w-0 flex-1 text-sm text-chrome">
        {billingSentence}
        {error && <span className="mt-1 block text-[11px] text-red-400">{error}</span>}
      </div>
      {action && (
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => run(action.run)}
            disabled={busy !== null}
            className="rounded-sm border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50"
          >
            {busy === action.run ? action.busyLabel : action.label}
          </button>
        </div>
      )}
    </div>
  );
}
