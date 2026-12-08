"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Bills one approved change order: posts the `change_order` billing action,
 * which drafts a client invoice for the order's client price and links the
 * order to it. The producer then reviews the draft the same as any other
 * action-built invoice. Only rendered when the order is approved, priced,
 * and not already attached to a live invoice.
 */
export default function BillChangeOrderButton({
  projectId,
  changeOrderId,
  label,
}: {
  projectId: string;
  changeOrderId: string;
  label: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function bill() {
    setStatus("sending");
    setError(null);
    const response = await fetch(
      `/api/production/projects/${projectId}/invoices/from-action`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change_order", changeOrderId }),
      },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not bill this change order");
      setStatus("error");
      return;
    }
    const invoice = (await response.json()) as { id: string };
    router.push(`/app/production/projects/${projectId}/invoicing/${invoice.id}`);
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={bill}
        disabled={status === "sending"}
        className="rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black disabled:opacity-60"
      >
        {status === "sending" ? `${label} …` : label}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
