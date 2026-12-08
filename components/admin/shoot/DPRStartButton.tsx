"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  dprId: string;
}

/**
 * Calls the `draft -> in_progress` half of the DPR state machine
 * (`lib/dpr-status.ts`). Without it a report can never leave `draft`, and the
 * wrap button 409s on every press.
 *
 * Ported from GLM Admin `components/admin/shoot/DPRStartButton.tsx`
 * (donor commit ba279ddd, "fix(shoot): make the daily production report
 * reachable").
 */
export default function DPRStartButton({ dprId }: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/shoot/dprs/${dprId}/start`, {
        method: "POST",
      });
      if (!res.ok) {
        const body: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not start the day.");
      }
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not start the day.";
      setError(`${message} Press Start day to try again.`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={start}
        disabled={submitting}
        className="min-h-[44px] px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {submitting ? "Starting..." : "Start day"}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
