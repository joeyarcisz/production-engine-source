"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ResolveAlertButton({ alertId }: { alertId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function resolve() {
    const note = window.prompt("Resolution note");
    if (!note?.trim()) return;
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/admin/quickbooks/reconcile-alerts/${alertId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? `Resolve failed (${res.status})`);
        setStatus("error");
        return;
      }
      router.refresh();
    } catch {
      setError("The alert could not be resolved. Try again.");
      setStatus("error");
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={resolve}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest border border-steel/40 px-2 py-1 text-steel hover:border-white hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
      >
        {status === "sending" ? "Resolving..." : "Mark resolved"}
      </button>
      {error ? <span className="text-[10px] text-red-300">{error}</span> : null}
    </div>
  );
}
