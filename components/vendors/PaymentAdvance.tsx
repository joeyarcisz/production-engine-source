"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VendorPaymentState } from "@prisma/client";
import { nextVendorPaymentStates } from "@/lib/vendor-commitment-status";
import { ActionButton, ErrorLine } from "./ProcurementKit";

/**
 * Moves a vendor invoice's payment to one of the states it can legally reach.
 *
 * This is a branch, not a ladder. A payment can be scheduled, paid, disputed or
 * voided straight out of `pending`, and a dispute can go back to `pending`, so
 * there is no single "next step" to offer. The buttons come from
 * `nextVendorPaymentStates`, which is the same table the route guards with, so
 * every button drawn here is one the API will accept. `paid` and `voided` are
 * terminal and render nothing.
 */
// `scheduled` reads as "Approved" because that is what VendorPaymentStatusChip
// already calls it. The button and the chip it produces have to agree, or the
// producer approves a payment and watches a different word appear.
const LABELS: Record<VendorPaymentState, string> = {
  pending: "Reopen",
  scheduled: "Approve",
  paid: "Mark paid",
  disputed: "Dispute",
  voided: "Void",
};

const TONES: Partial<Record<VendorPaymentState, "primary" | "danger">> = {
  paid: "primary",
  disputed: "danger",
  voided: "danger",
};

export default function PaymentAdvance({
  invoiceId,
  state,
  size = "compact",
}: {
  invoiceId: string;
  state: VendorPaymentState;
  size?: "compact" | "touch";
}) {
  const router = useRouter();
  const [pending, setPending] = useState<VendorPaymentState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const moves = nextVendorPaymentStates(state);
  if (moves.length === 0) return null;

  async function move(to: VendorPaymentState) {
    setPending(to);
    setError(null);
    const res = await fetch(`/api/vendor-invoices/${invoiceId}/payment-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: to }),
    });
    setPending(null);
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not move the payment");
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {moves.map((to) => (
        <ActionButton
          key={to}
          onClick={() => move(to)}
          pending={pending === to}
          label={LABELS[to]}
          tone={TONES[to] ?? "neutral"}
          size={size}
        />
      ))}
      <ErrorLine message={error} />
    </span>
  );
}
