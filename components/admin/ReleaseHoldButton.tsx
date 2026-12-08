"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

export default function ReleaseHoldButton({ holdId }: { holdId: string }) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (closed) return null;
  async function release() {
    setSending(true);
    setError(null);
    const response = await fetch(`/api/pre-pro/holds/${holdId}/release`, {
      method: "POST",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not release hold");
      setSending(false);
      return;
    }
    setSending(false);
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={release}
        disabled={sending}
        className="rounded border border-card-border bg-transparent px-3 py-1.5 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50"
      >
        {sending ? "Releasing..." : "Release hold"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
