"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CollectionStage } from "@prisma/client";
import { dollarsToCents } from "@/lib/money";
import OwnerSelect from "@/components/admin/OwnerSelect";

interface Props {
  projectId: string;
}

const STAGE_LABELS: Record<CollectionStage, string> = {
  current: "Current",
  aging_30: "30 days",
  aging_60: "60 days",
  aging_90: "90 days",
  aging_over: "90+ days",
  written_off: "Written off",
  paid: "Paid",
};

export default function CollectionNoteForm({ projectId }: Props) {
  const router = useRouter();
  // Input holds DOLLARS as typed; converted to integer cents once, on
  // submit. CollectionNote.amountOutstandingCents is a cents column.
  const [amountOutstandingDollars, setAmountOutstanding] = useState("");
  const [invoiceSentAt, setInvoiceSentAt] = useState("");
  const [stage, setStage] = useState<CollectionStage | "">("");
  const [followUpAt, setFollowUpAt] = useState("");
  const [note, setNote] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    setFormStatus("sending");
    setError(null);

    let amountCents: number;
    try {
      amountCents = dollarsToCents(amountOutstandingDollars.trim());
    } catch {
      setError("Amount outstanding must be a dollar amount");
      setFormStatus("error");
      return;
    }
    if (amountCents < 0) {
      setError("Amount outstanding must be a non-negative dollar amount");
      setFormStatus("error");
      return;
    }

    const res = await fetch("/api/wrap/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        amountOutstandingCents: amountCents,
        invoiceSentAt: invoiceSentAt
          ? new Date(invoiceSentAt).toISOString()
          : undefined,
        stage: stage === "" ? undefined : stage,
        followUpAt: followUpAt
          ? new Date(followUpAt).toISOString()
          : undefined,
        note: note.trim(),
        ownerUserId: ownerUserId || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not add collection note");
      setFormStatus("error");
      return;
    }

    setAmountOutstanding("");
    setInvoiceSentAt("");
    setStage("");
    setFollowUpAt("");
    setNote("");
    setOwnerUserId("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Amount outstanding ($)
          </span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amountOutstandingDollars}
            onChange={(e) => setAmountOutstanding(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="12500"
          />
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Invoice sent
          </span>
          <input
            type="date"
            value={invoiceSentAt}
            onChange={(e) => setInvoiceSentAt(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      </div>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Stage (leave blank to set it from the due date)
          </span>
          <select
            value={stage}
            onChange={(e) =>
              setStage(e.target.value === "" ? "" : (e.target.value as CollectionStage))
            }
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            <option value="">From due date</option>
            {(Object.keys(STAGE_LABELS) as CollectionStage[]).map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Follow up
          </span>
          <input
            type="date"
            value={followUpAt}
            onChange={(e) => setFollowUpAt(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Note
        </span>
        <textarea aria-label="Left voicemail with accounts payable, expecting wire next Tuesday, etc."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          required
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
          placeholder="Left voicemail with accounts payable, expecting wire next Tuesday, etc."
        />
      </label>

      {/* Who on the workspace is chasing this money. It asked for an "Owner
          user ID" as free text, which a producer cannot know, and the tables
          then printed the first eight characters of whatever was typed. */}
      <OwnerSelect
        value={ownerUserId}
        onChange={setOwnerUserId}
        className="block"
      />

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Saving..." : "Add note"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
