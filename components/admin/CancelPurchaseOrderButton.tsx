"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CancelPurchaseOrderButton({
  purchaseOrderId,
}: {
  purchaseOrderId: string;
}) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel(event: React.MouseEvent) {
    // POCard/CommitmentCard wrap this button in a card-level Link; stop the
    // click from bubbling into that navigation.
    event.preventDefault();
    event.stopPropagation();
    setSending(true);
    setError(null);
    const response = await fetch(
      `/api/purchase-orders/${purchaseOrderId}/cancel`,
      { method: "POST" },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not cancel purchase order");
      setSending(false);
      return;
    }
    setSending(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={cancel}
        disabled={sending}
        className="rounded-sm border border-card-border px-2.5 py-1 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-[#7e2f2f]/60 hover:text-[#7e2f2f] disabled:opacity-50 font-[family-name:var(--font-heading)]"
      >
        {sending ? "Cancelling..." : "Cancel PO"}
      </button>
      {error && <p className="text-right text-[10px] text-[#7e2f2f]">{error}</p>}
    </div>
  );
}
