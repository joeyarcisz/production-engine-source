"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

/**
 * Undoes an automatic match between a hot cost and the receipt or card charge
 * it looked like (lib/hot-cost-settlement.ts). The hot cost then books its
 * own actual again, and is never matched again.
 */
export default function HotCostNotSameButton({
  hotCostId,
  disabled = false,
}: {
  hotCostId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function keepOwn() {
    if (submitting || disabled) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/shoot/hot-costs/${hotCostId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepOwnActual: true }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not separate them."));
      router.refresh();
    } catch (err) {
      setError(`${displayErrorMessage(err, "Could not separate them.")} Nothing changed.`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={keepOwn}
        disabled={submitting || disabled}
        className="paper-bare text-xs text-muted underline hover:text-steel disabled:opacity-50"
      >
        {submitting ? "Separating..." : "Not the same purchase"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
