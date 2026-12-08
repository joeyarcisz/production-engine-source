"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionButton, ErrorLine } from "./ProcurementKit";

/**
 * Cancels a PO. The endpoint voids the PO's committed ledger row so the
 * project's committed cost drops back, which is the whole point of cancelling
 * rather than deleting.
 */
export default function PurchaseOrderActions({ purchaseOrderId }: { purchaseOrderId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/purchase-orders/${purchaseOrderId}/cancel`, { method: "POST" });
    setPending(false);
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not cancel the purchase order");
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <ActionButton onClick={cancel} pending={pending} label="Cancel PO" tone="danger" />
      <ErrorLine message={error} />
    </div>
  );
}
