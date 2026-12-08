"use client";

/**
 * Phase 6: inline cancel-booking action.
 *
 * Lives on a populated booking row in LockedEngagementsSection (Person
 * detail) and on ProjectBookingsList (Project detail Crew/Cast tab).
 * Default state per Rule 5: a small "Cancel" button. Click expands an
 * inline rationale input + confirm + dismiss; second click executes.
 *
 * Cancellation is irreversible from the UI in Phase 6 (see route
 * handler comments). The rationale is optional; producers can
 * confirm without one. POSTs to the project-scoped cancel route.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface Props {
  projectId: string;
  bookingId: string;
  /** Called locally on success so populated lists can drop the row
   *  from their state without waiting on a full route refresh. */
  onCancelled?: () => void;
}

export default function BookingCancellationInline({
  projectId,
  bookingId,
  onCancelled,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-red-300 underline underline-offset-2 font-[family-name:var(--font-heading)] transition-colors"
      >
        Cancel booking
      </button>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/bookings/${bookingId}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cancellationReason: reason.trim() || null,
          }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The booking could not be cancelled. Try again.",
          ),
        );
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() ||
            "The booking could not be cancelled. Try again.",
        );
      }
      setStatus("idle");
      setOpen(false);
      setReason("");
      if (onCancelled) {
        onCancelled();
      } else {
        router.refresh();
      }
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(
          err,
          "The booking could not be cancelled. Try again.",
        ),
      );
    }
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2 flex-wrap">
      <input aria-label="reason (optional)"
        type="text"
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="reason (optional)"
        className="flex-1 min-w-[180px] bg-black/40 border border-card-border px-2 py-1 text-[12px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
      />
      <button
        type="submit"
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest bg-red-500/20 text-red-200 border border-red-500/40 hover:bg-red-500/30 px-2.5 py-1 rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        {status === "sending" ? "Cancelling..." : "Confirm cancel"}
      </button>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setReason("");
          setError(null);
        }}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Dismiss
      </button>
      {error ? (
        <span className="text-[10px] text-red-300">{error}</span>
      ) : null}
    </form>
  );
}
