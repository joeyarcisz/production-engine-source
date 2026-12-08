"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

export default function ConfirmHoldButton({ holdId }: { holdId: string }) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (closed) return null;
  async function confirm() {
    setSending(true);
    setError(null);
    const response = await fetch(`/api/pre-pro/holds/${holdId}/confirm`, {
      method: "POST",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not confirm hold");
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
        onClick={confirm}
        disabled={sending}
        className="rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black disabled:opacity-50"
      >
        {sending ? "Confirming..." : "Confirm hold"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
