"use client";

/**
 * Correct the brief text. Submitting updates ONLY the brief; the current
 * scope read stays as-is and shows its stale marker until regenerated
 * (corrections never silently re-price).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";

export function CorrectBriefForm({ briefId, initialText }: { briefId: string; initialText: string }) {
  const router = useRouter();
  const [text, setText] = useState(initialText);
  const [state, setState] = useState<"idle" | "working" | "error">("idle");

  async function onSubmit() {
    if (state === "working" || !text.trim()) return;
    setState("working");
    try {
      const res = await fetch(`/api/app/intake/${briefId}/correct`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        setState("error");
        return;
      }
      setState("idle");
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return (
    <details className="border border-card-border rounded">
      <summary className="cursor-pointer px-4 py-3 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">
        Correct the brief
      </summary>
      <div className="px-4 pb-4 space-y-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={state === "working"}
          rows={8}
          className="w-full bg-transparent border border-card-border rounded p-3 text-xs text-white focus:outline-none focus:border-steel resize-y"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={onSubmit}
            disabled={state === "working" || !text.trim()}
            className="px-4 py-2 rounded border border-card-border text-[11px] font-bold uppercase tracking-widest text-white font-[family-name:var(--font-heading)] disabled:opacity-40 hover:border-steel transition-colors"
          >
            {state === "working" ? "Saving…" : "Save correction"}
          </button>
          <span className="text-[10px] text-muted">
            Saving marks the current read stale; regenerate for fresh numbers.
          </span>
          {state === "error" && <span className="text-xs text-red-400">Save failed. Try again.</span>}
        </div>
      </div>
    </details>
  );
}
