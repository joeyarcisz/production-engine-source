"use client";

/**
 * Phase 6: archive / unarchive a Person via inline two-step confirm.
 *
 * Default state per Rule 5: a single small button. First click reveals
 * an inline confirm prompt + Cancel; second click executes. No modal,
 * no full-screen overlay.
 *
 * Two render modes:
 *   archived=false  (active Person, on PersonDetailHeader)
 *     button label: Archive
 *     confirm verb: archive
 *     endpoint:     DELETE /api/people/[id]
 *
 *   archived=true   (already-archived Person, on the soft-delete frame)
 *     button label: Unarchive
 *     confirm verb: unarchive
 *     endpoint:     POST /api/people/[id]  body { action: "unarchive" }
 *
 * Both end states route-refresh on success. Unarchive surfaces the
 * Person back in the list and pickers; archive removes it from both
 * without touching historical bookings, rate cards, or activities.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface Props {
  personId: string;
  archived?: boolean;
}

export default function PersonArchiveAction({ personId, archived = false }: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function execute() {
    const fallback = archived
      ? "The person could not be restored. Try again."
      : "The person could not be archived. Try again.";
    setStatus("sending");
    setError(null);
    try {
      const res = archived
        ? await fetch(`/api/people/${personId}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "unarchive" }),
          })
        : await fetch(`/api/people/${personId}`, { method: "DELETE" });
      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, fallback));
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(data.error?.trim() || fallback);
      }
      setStatus("idle");
      setConfirming(false);
      if (archived) {
        router.refresh();
      } else {
        // After archiving from the detail page, send the producer
        // back to the list, where the row will no longer appear.
        router.push("/app/people");
        router.refresh();
      }
    } catch (err) {
      setStatus("error");
      setError(displayErrorMessage(err, fallback));
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`person-archive-action text-[10px] uppercase tracking-widest px-3 py-1.5 border rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
          archived
            ? "person-archive-action--restore border-[#3b654d]/40 text-[#3b654d] hover:bg-[#3b654d]/12"
            : "person-archive-action--archive border-red-500/40 text-red-300 hover:bg-red-500/10"
        }`}
      >
        {archived ? "Unarchive" : "Archive"}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-[11px] text-chrome">
        {archived
          ? "Restore this Person to the directory?"
          : "Archive this Person? Historical data is preserved."}
      </span>
      <button
        type="button"
        onClick={execute}
        disabled={status === "sending"}
        className={`person-archive-confirm text-[10px] uppercase tracking-widest px-3 py-1.5 rounded-sm border font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50 ${
          archived
            ? "person-archive-confirm--restore bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 border-emerald-500/40"
            : "person-archive-confirm--archive bg-red-500/20 text-red-200 hover:bg-red-500/30 border-red-500/40"
        }`}
      >
        {status === "sending"
          ? archived
            ? "Restoring..."
            : "Archiving..."
          : archived
            ? "Yes, unarchive"
            : "Yes, archive"}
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
      {error ? (
        <span className="text-[10px] text-red-300">{error}</span>
      ) : null}
    </div>
  );
}
