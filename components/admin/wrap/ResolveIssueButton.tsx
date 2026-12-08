"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  issueId: string;
}

export default function ResolveIssueButton({ issueId }: Props) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function resolve() {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/wrap/open-issues/${issueId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not resolve issue");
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
        onClick={resolve}
        disabled={sending}
        className="self-start px-3 py-1 bg-[#3b654d]/12 text-[#3b654d] rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
      >
        {sending ? "Resolving..." : "Resolve"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
