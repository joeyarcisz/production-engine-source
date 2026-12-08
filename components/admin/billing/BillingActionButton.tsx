"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * One-click billing action. POSTs to the project's from-action route, which
 * creates a fully pre-filled client-invoice Document, then navigates the
 * producer into the EXISTING /admin/documents/[id] editor (full-page route, no
 * modal or drawer) for any per-client tweaks before the existing Resend send +
 * QuickBooks mirror. The dollar amount is baked into `label` by the parent
 * (formatCents at the render boundary); this component never formats money.
 */

type ActionStatus = "idle" | "sending" | "error";

export default function BillingActionButton({
  projectId,
  action,
  percentage,
  label,
  primary = false,
}: {
  projectId: string;
  action: "deposit" | "remaining_balance";
  percentage?: number;
  label: string;
  primary?: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<ActionStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  const base =
    "text-[10px] uppercase tracking-widest px-3 py-2 rounded transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50 disabled:cursor-not-allowed";
  const tone = primary
    ? "bg-steel text-black hover:bg-white"
    : "border border-steel/60 text-white hover:border-steel hover:bg-white/5";

  async function run() {
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/invoices/from-action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(percentage !== undefined ? { percentage } : {}),
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as { id?: string };
        if (data.id) {
          // The route creates a project invoice, not a document. The donor
          // lands on /admin/documents because its billing actions write a
          // Document; here the id is a ClientInvoice, and the documents page
          // answers it with "This record is gone".
          router.push(`/app/production/projects/${projectId}/invoicing/${data.id}`);
          return;
        }
        setError("The invoice was not created. Try again.");
        setStatus("error");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error || "Could not create the invoice.");
      setStatus("error");
    } catch {
      setError("Could not reach the server. Try again.");
      setStatus("error");
    }
  }

  const errorId = `billing-action-error-${action}`;
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={run}
        disabled={status === "sending"}
        aria-busy={status === "sending"}
        aria-describedby={status === "error" ? errorId : undefined}
        className={`${base} ${tone}`}
      >
        {/* Keep the dollar amount visible while sending (label carries it); the
            trailing marker + aria-busy signal the in-flight state. */}
        {status === "sending" ? `${label} …` : label}
      </button>
      {status === "error" && error ? (
        <p id={errorId} className="text-[10px] text-red-400/90">
          {error}
        </p>
      ) : null}
    </div>
  );
}
