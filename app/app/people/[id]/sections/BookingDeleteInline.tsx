"use client";

/**
 * Hard-delete affordance for a CANCELLED Booking row.
 *
 * Renders next to the "Cancelled" badge on both ProjectBookingsList
 * (project crew surface) and LockedEngagementsSection (person detail
 * surface). Two-click confirm: first click expands, second click
 * executes the DELETE.
 *
 * Active bookings cannot be deleted from the UI; they must go through
 * BookingCancellationInline first so the variance snapshot is captured.
 * The server enforces this independently (409 on uncancelled rows).
 */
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
  onDeleted?: () => void;
}

export default function BookingDeleteInline({
  projectId,
  bookingId,
  onDeleted,
}: Props) {
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function execute() {
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/bookings/${bookingId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The row could not be removed. Try again."),
        );
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The row could not be removed. Try again.",
        );
      }
      if (onDeleted) {
        onDeleted();
      }
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The row could not be removed. Try again."),
      );
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-red-300 underline underline-offset-2 font-[family-name:var(--font-heading)] transition-colors"
      >
        Remove row
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <button
        type="button"
        onClick={execute}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest bg-red-500/20 text-red-200 border border-red-500/40 hover:bg-red-500/30 px-2.5 py-1 rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        {status === "sending" ? "Removing..." : "Confirm remove"}
      </button>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          setError(null);
          setStatus("idle");
        }}
        disabled={status === "sending"}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Dismiss
      </button>
      {error ? (
        <span className="text-[10px] text-red-300">{error}</span>
      ) : null}
    </div>
  );
}
