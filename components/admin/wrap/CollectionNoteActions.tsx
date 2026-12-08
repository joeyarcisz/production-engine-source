"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CollectionStage } from "@prisma/client";
import { dollarsToCents } from "@/lib/money";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { todayIsoInBrowserZone } from "@/lib/dates";

/**
 * Moving a collection note along, and closing it out when the money lands.
 *
 * CollectionNoteForm wrote a note at whatever stage was chosen and nothing
 * could change it. PATCH /api/wrap/collections/[id] accepted stage, amount,
 * dates and owner, and had no caller.
 *
 * The aging figures on this page are compiled from these rows, not from
 * invoices: `compileAgingSnapshot` in lib/collections.ts sums
 * `amountOutstandingCents` for every note that is not `paid` or `written_off`.
 * With no way to move a note, the moment a client actually paid, the note kept
 * counting. "Outstanding" on the wrap collections page could only ever go up.
 *
 * Mark paid is its own control because it is three edits that have to happen
 * together, and doing them by hand one at a time is how a note ends up at
 * stage paid still carrying a balance.
 */

const STAGES: CollectionStage[] = [
  "current",
  "aging_30",
  "aging_60",
  "aging_90",
  "aging_over",
  "written_off",
  "paid",
];

const STAGE_LABELS: Record<CollectionStage, string> = {
  current: "Current",
  aging_30: "30 days",
  aging_60: "60 days",
  aging_90: "90 days",
  aging_over: "Over 90",
  written_off: "Written off",
  paid: "Paid",
};

export default function CollectionNoteActions({
  noteId,
  stage,
  amountOutstandingCents,
  followUpAt,
}: {
  noteId: string;
  stage: CollectionStage;
  amountOutstandingCents: number;
  /** ISO day, or empty when there is no follow-up date. */
  followUpAt: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "paid" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nextStage, setNextStage] = useState<CollectionStage>(stage);
  const [amount, setAmount] = useState((amountOutstandingCents / 100).toFixed(2));
  const [nextFollowUp, setNextFollowUp] = useState(followUpAt);

  async function patch(label: "save" | "paid", body: Record<string, unknown>) {
    setBusy(label);
    setError(null);
    try {
      const response = await fetch(`/api/wrap/collections/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this note");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this note");
    } finally {
      setBusy(null);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    let cents: number;
    try {
      cents = dollarsToCents(amount.trim() === "" ? "0" : amount.trim());
    } catch {
      setError("Outstanding must be a dollar amount, for example 4200.00");
      return;
    }
    await patch("save", {
      stage: nextStage,
      amountOutstandingCents: cents,
      followUpAt: nextFollowUp ? nextFollowUp : null,
    });
  }

  const settled = stage === "paid" || stage === "written_off";
  const linkClass =
    "font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50";
  const fieldClass =
    "rounded border border-card-border bg-transparent px-2 py-1 text-xs text-steel";

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-col gap-2">
        <select
          value={nextStage}
          onChange={(event) => setNextStage(event.target.value as CollectionStage)}
          aria-label="Stage"
          className={fieldClass}
        >
          {STAGES.map((value) => (
            <option key={value} value={value}>
              {STAGE_LABELS[value]}
            </option>
          ))}
        </select>
        <input
          {...MONEY_INPUT_PROPS}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          aria-label="Outstanding"
          className={fieldClass}
        />
        <input
          type="date"
          value={nextFollowUp}
          onChange={(event) => setNextFollowUp(event.target.value)}
          aria-label="Follow up"
          className={fieldClass}
        />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy !== null} className={linkClass}>
            {busy === "save" ? "Saving" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setError(null);
            }}
            disabled={busy !== null}
            className={linkClass}
          >
            Cancel
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        )}
      </form>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setEditing(true)}
          disabled={busy !== null}
          className={linkClass}
        >
          Update
        </button>
        {!settled && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              patch("paid", {
                stage: "paid",
                // Aging sums the outstanding balance of every note that is not
                // paid or written off. Leaving the balance behind would move
                // the row out of the aging buckets while the total it feeds
                // stayed wrong.
                amountOutstandingCents: 0,
                paidAt: todayIsoInBrowserZone(),
              })
            }
            className={`${linkClass} hover:text-emerald-300`}
          >
            {busy === "paid" ? "Saving" : "Mark paid"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
