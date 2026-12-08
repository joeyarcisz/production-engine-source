"use client";

/**
 * Regenerate the scope read: POSTs to the server, then navigates to the
 * canonical href the server returns (C5). The superseded version stays in
 * history with its stale marker.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";

export function RegenerateButton({ briefId }: { briefId: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "working" | "error">("idle");

  async function onRegenerate() {
    if (state === "working") return;
    setState("working");
    try {
      const res = await fetch(`/api/app/intake/${briefId}/regenerate`, { method: "POST" });
      const data = (await res.json().catch(() => null)) as { href?: string } | null;
      if (!res.ok || !data?.href) {
        setState("error");
        return;
      }
      setState("idle");
      router.push(data.href);
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return (
    <span className="inline-flex items-center gap-3">
      <button
        onClick={onRegenerate}
        disabled={state === "working"}
        className="px-4 py-2 rounded border border-card-border text-[11px] font-bold uppercase tracking-widest text-white font-[family-name:var(--font-heading)] disabled:opacity-40 hover:border-steel transition-colors"
      >
        {state === "working" ? "Regenerating…" : "Regenerate"}
      </button>
      {state === "error" && <span className="text-xs text-red-400">Regeneration failed. Try again.</span>}
    </span>
  );
}
