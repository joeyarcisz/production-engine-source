"use client";

/**
 * Two-step "Stop drip sequence" button for an active discovery-followup
 * drip on a Contact. First click reveals a confirm + Cancel; second
 * click POSTs to /api/people/contacts/[id]/drip-pause and route-refreshes.
 *
 * Mirrors PersonArchiveAction's two-step UX so the producer can't
 * accidentally kill an in-flight sequence with one stray click.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

export default function DripPauseButton({
  contactId,
}: {
  contactId: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function pause() {
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/people/contacts/${contactId}/drip-pause`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doNotContact: false }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The sequence could not be stopped. Try again.",
          ),
        );
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The sequence could not be stopped. Try again.",
        );
      }
      setStatus("idle");
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(
          err,
          "The sequence could not be stopped. Try again.",
        ),
      );
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-red-300 font-[family-name:var(--font-heading)] transition-colors"
      >
        Stop sequence
      </button>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <span className="text-[11px] text-chrome">Stop the follow-up emails?</span>
      <button
        type="button"
        onClick={pause}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest px-2 py-0.5 border border-red-500/40 text-red-300 hover:bg-red-500/10 font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        {status === "sending" ? "Stopping..." : "Yes, stop"}
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          setError(null);
        }}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Cancel
      </button>
      {error ? <span className="text-[10px] text-red-300">{error}</span> : null}
    </span>
  );
}
