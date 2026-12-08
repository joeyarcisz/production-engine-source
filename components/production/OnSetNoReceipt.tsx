"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { OnSetBudgetLine } from "@/components/production/OnSetReceiptCard";
import type { OnSetMissingCharge } from "@/components/production/OnSetMissingReceipts";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

const fieldClass = "mt-1 w-full min-h-[44px] rounded border border-card-border bg-transparent px-3 py-2 text-base text-steel";
const labelClass = "text-[10px] uppercase tracking-widest text-muted";
const quietButton =
  "min-h-[44px] rounded border border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel disabled:opacity-50";

/**
 * The other ways out of "no receipt" on set: a charge that never had one (a
 * parking app, a pump that printed nothing) gets a note saying why, which is
 * the missing-receipt note an accountant asks for at wrap, and goes on this
 * job's books if it was not there yet. An unsorted charge that was not the
 * job's at all can be marked personal.
 */
export default function OnSetNoReceipt({
  projectId,
  charge,
  budgetLines,
}: {
  projectId: string;
  charge: OnSetMissingCharge;
  budgetLines: OnSetBudgetLine[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [budgetLineItemId, setBudgetLineItemId] = useState(charge.suggestedBudgetLineItemId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/production/projects/${projectId}/card-charges`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, transactionId: charge.transactionId }),
      });
      if (!response.ok) throw new ApiMessageError(await readApiError(response, "That did not save. Try again."));
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "That did not save. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setOpen(true)} disabled={busy} className={quietButton}>
            No receipt for this one
          </button>
          {charge.why === "shoot" ? (
            <button type="button" onClick={() => send({ action: "personal" })} disabled={busy} className={quietButton}>
              {busy ? "Saving..." : "Personal, not the job's"}
            </button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send({
          action: "no-receipt",
          note,
          budgetLineItemId: charge.why === "shoot" ? budgetLineItemId || null : undefined,
        });
      }}
      className="space-y-3 rounded-md border border-card-border bg-card p-4"
    >
      <label className="block">
        <span className={labelClass}>What was it for, and why no receipt?</span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          required
          maxLength={500}
          rows={2}
          placeholder="Parking for the grip truck, paid in the app"
          className={fieldClass}
        />
      </label>
      {charge.why === "shoot" ? (
        <label className="block">
          <span className={labelClass}>Budget line (optional)</span>
          <select value={budgetLineItemId} onChange={(event) => setBudgetLineItemId(event.target.value)} className={fieldClass}>
            <option value="">Not coded to a budget line</option>
            {budgetLines.map((line) => (
              <option key={line.id} value={line.id}>
                {line.category} ({line.description})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <p className="text-xs text-muted">
        {charge.why === "shoot" ? "It goes on this job's books with your note." : "Your note stays with the charge for the accountant."}
      </p>
      {error ? (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] flex-1 rounded border border-steel bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save note"}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={quietButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}
