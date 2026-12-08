"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

export type CrewBillOption = { id: string; label: string };

/**
 * Names the crew bill a labor hot cost (overtime, a meal penalty, an extra
 * day player) is paid on. Once that bill is paid, the hot cost leaves what
 * the burn report and EFC count as still owed (lib/off-ledger-spend.ts), so
 * the overtime is not owed and paid at once.
 */
export default function HotCostCrewBillPicker({
  hotCostId,
  bills,
  value,
  disabled = false,
}: {
  hotCostId: string;
  bills: CrewBillOption[];
  value: string | null;
  disabled?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(next: string) {
    if (submitting || disabled) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/shoot/hot-costs/${hotCostId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paidOnCrewInvoiceId: next || null }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not save the crew bill."));
      router.refresh();
    } catch (err) {
      setError(`${displayErrorMessage(err, "Could not save the crew bill.")} Nothing changed.`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {/* Once a bill is named, the note beside this already says so. */}
      <label htmlFor={id} className={value ? "sr-only" : "text-xs text-muted"}>
        Paid on
      </label>
      <select
        id={id}
        value={value ?? ""}
        disabled={submitting || disabled}
        onChange={(event) => choose(event.target.value)}
        className="paper-bare rounded border border-card-border bg-transparent px-1 py-0.5 text-xs text-steel disabled:opacity-50"
      >
        <option value="">No crew bill yet</option>
        {bills.map((bill) => (
          <option key={bill.id} value={bill.id}>
            {bill.label}
          </option>
        ))}
      </select>
      {error && (
        <span role="alert" className="text-xs text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
