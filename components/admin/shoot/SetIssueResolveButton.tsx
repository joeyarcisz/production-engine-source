"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface Props {
  issueId: string;
  /** True when the paired ApprovalHold is still open. */
  hasActiveHold: boolean;
  /**
   * The wrapped-DPR capture lock. On the DPR detail page a wrapped report is a
   * historical record, so every mutating control there closes with the rest of
   * the page. The project-level set issues list is not DPR-scoped and stays
   * open, which is where a hold on a wrapped day gets cleared.
   */
  disabled?: boolean;
}

/**
 * Resolves a set issue, which is also the only way to clear the ApprovalHold a
 * safety-critical issue creates. PATCH /api/shoot/set-issues/[id] had no caller
 * at all before this, so the hold SetIssueForm promises a producer can clear
 * was permanent.
 *
 * Ported from GLM Admin components/admin/shoot/SetIssueResolveButton.tsx
 * (donor commits b836c292 and 2358a9a0).
 */
export default function SetIssueResolveButton({
  issueId,
  hasActiveHold,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const label = hasActiveHold ? "Resolve and clear hold" : "Resolve";

  async function resolve() {
    if (submitting || disabled) return;
    // Only the hold clear gets a confirm. Closing an info or warning issue is
    // routine; releasing a safety hold lets related approvals proceed.
    if (hasActiveHold) {
      const ok = window.confirm(
        "Resolve this issue? Clearing the approval hold lets related approvals proceed.",
      );
      if (!ok) return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/shoot/set-issues/${issueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolvedAt: new Date().toISOString() }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not resolve the issue."),
        );
      }
      router.refresh();
    } catch (err) {
      setError(
        `${displayErrorMessage(err, "Could not resolve the issue.")} Nothing changed, press ${label} to try again.`,
      );
    } finally {
      // Always release the button. A rejected or hanging fetch would otherwise
      // leave it stuck on "Resolving..." with no message and no way to retry.
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* The label wraps rather than nowrapping: on the set issues table it
          sits in a cell inside an overflow-x-auto wrapper, and holding the
          whole phrase on one line pushed the last column off a phone. */}
      <button
        type="button"
        onClick={resolve}
        disabled={submitting || disabled}
        className="min-h-[44px] px-3 py-2 border border-card-border rounded text-[10px] uppercase tracking-widest text-steel hover:bg-white/5 disabled:opacity-50"
      >
        {submitting ? "Resolving..." : label}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
