"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClientInvoiceStatus } from "@prisma/client";
import { canTransitionClientInvoice } from "@/lib/client-invoice-lifecycle";

/**
 * The invoice lifecycle controls. These are the only UI callers of
 * PATCH /api/production/projects/[id]/invoices/[invoiceId]; before this the
 * route existed and worked but nothing in the product ever called it, so every
 * invoice a producer created was stuck in `draft` forever and could never be
 * issued.
 *
 * The allowed moves come from canTransitionClientInvoice() so the buttons can
 * never offer a transition the server will reject with a 409. Payment state is
 * derived only from the append-only receipt ledger.
 *
 * Ported in spirit from the donor's billing-status card
 * (gearedlikeamachine/components/documents/ClientInvoiceLifecyclePanel.tsx:
 * one compact row, zero modals, inline error, buttons disabled while busy).
 * The donor drives a Document-backed invoice through a ledger-only endpoint;
 * this repo drives the ClientInvoice record itself, which is its system of
 * record for billing.
 */

const ACTIONS: { status: ClientInvoiceStatus; label: string; busy: string }[] = [
  { status: "sent", label: "Mark as sent", busy: "Sending..." },
  { status: "void", label: "Void", busy: "Voiding..." },
];

export default function InvoiceLifecycleActions({
  projectId,
  invoiceId,
  status,
}: {
  projectId: string;
  invoiceId: string;
  status: ClientInvoiceStatus;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<ClientInvoiceStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const available = ACTIONS.filter(
    (action) =>
      action.status !== status && canTransitionClientInvoice(status, action.status),
  );
  if (available.length === 0) return null;

  async function move(next: ClientInvoiceStatus) {
    setBusy(next);
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/invoices/${invoiceId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ status: next }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update the invoice.");
        return;
      }
      router.refresh();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {available.map((action) => (
        <button
          key={action.status}
          type="button"
          onClick={() => move(action.status)}
          disabled={busy !== null}
          className="border border-card-border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:border-steel transition-colors disabled:opacity-50"
        >
          {busy === action.status ? action.busy : action.label}
        </button>
      ))}
      {error ? <span className="text-xs text-red-400">{error}</span> : null}
    </div>
  );
}
