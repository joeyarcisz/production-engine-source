"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  recordId: string;
  verified?: boolean;
}

export default function VerifyArchiveButton({ recordId, verified }: Props) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function verify() {
    setSending(true);
    setError(null);

    const res = await fetch(`/api/wrap/archive-records/${recordId}/verify`, {
      method: "POST",
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not verify archive record");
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
        onClick={verify}
        disabled={sending}
        className="self-start px-3 py-1 bg-[#3b654d]/12 text-[#3b654d] rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {sending ? "Verifying..." : verified ? "Re-verify" : "Verify"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
