"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionButton, ErrorLine } from "./ProcurementKit";

/**
 * Sends a vendor invoice to QuickBooks as a Bill (POST
 * /api/vendor-invoices/[id]/quickbooks), or, once sent, offers to pull the
 * Bill's paid status back or delete it. Mirrors PaymentAdvance's shape: one
 * fetch, a pending flag per action, and an inline error rather than a silent
 * failure.
 */
export default function VendorInvoiceQuickBooksButton({
  invoiceId,
  qbBillId,
  qbBillSyncStatus,
}: {
  invoiceId: string;
  qbBillId: string | null;
  qbBillSyncStatus: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<"push" | "void" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: "push" | "void" | "refresh") {
    setPending(action);
    setError(null);
    const res = await fetch(`/api/vendor-invoices/${invoiceId}/quickbooks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setPending(null);
    const body: { error?: string } = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error ?? "QuickBooks sync failed");
      return;
    }
    router.refresh();
  }

  const isSynced = Boolean(qbBillId) && qbBillSyncStatus === "synced";

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {!isSynced && (
        <ActionButton
          onClick={() => run("push")}
          pending={pending === "push"}
          label="Send to QuickBooks"
        />
      )}
      {isSynced && (
        <>
          <ActionButton
            onClick={() => run("refresh")}
            pending={pending === "refresh"}
            label="Check QuickBooks status"
          />
          <ActionButton
            onClick={() => run("void")}
            pending={pending === "void"}
            label="Remove from QuickBooks"
            tone="danger"
          />
        </>
      )}
      {qbBillSyncStatus === "error" && (
        <span className="text-[10px] uppercase tracking-widest text-red-300 font-[family-name:var(--font-heading)]">
          QuickBooks sync failed
        </span>
      )}
      <ErrorLine message={error} />
    </span>
  );
}
