"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface Props {
  hotCostId: string;
  /**
   * The wrapped-DPR capture lock. On the DPR detail page a wrapped report is a
   * historical record, so every mutating control there closes with the rest of
   * the page. The project-level hot costs list is not DPR-scoped and stays
   * open, which is where a cost from a wrapped day gets approved.
   */
  disabled?: boolean;
}

/**
 * Approves a hot cost. PATCH /api/shoot/hot-costs/[id] had no caller anywhere
 * in the app before this, so every entry read "Pending" for the life of the
 * project no matter what the producer decided.
 *
 * Ported from GLM Admin components/admin/shoot/HotCostApproveButton.tsx
 * (donor commits b836c292 and 2358a9a0).
 */
export default function HotCostApproveButton({
  hotCostId,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    if (submitting || disabled) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/shoot/hot-costs/${hotCostId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved: true }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not approve the hot cost."),
        );
      }
      router.refresh();
    } catch (err) {
      setError(
        `${displayErrorMessage(err, "Could not approve the hot cost.")} Nothing changed, press Approve to try again.`,
      );
    } finally {
      // Always release the button. A rejected or hanging fetch would otherwise
      // leave it stuck on "Approving..." with no message and no way to retry.
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={approve}
        disabled={submitting || disabled}
        className="min-h-[44px] px-3 py-2 border border-card-border rounded text-[10px] uppercase tracking-widest text-steel hover:bg-white/5 disabled:opacity-50"
      >
        {submitting ? "Approving..." : "Approve"}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
