"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  dprId: string;
  initialMorningNotes: string | null;
  initialLunchCheckNotes: string | null;
  initialWrapNotes: string | null;
  disabled?: boolean;
}

export default function DPRNotesForm({
  dprId,
  initialMorningNotes,
  initialLunchCheckNotes,
  initialWrapNotes,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [morningNotes, setMorningNotes] = useState(initialMorningNotes ?? "");
  const [lunchCheckNotes, setLunchCheckNotes] = useState(initialLunchCheckNotes ?? "");
  const [wrapNotes, setWrapNotes] = useState(initialWrapNotes ?? "");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "saved" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch(`/api/shoot/dprs/${dprId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        morningNotes: morningNotes || null,
        lunchCheckNotes: lunchCheckNotes || null,
        wrapNotes: wrapNotes || null,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not save notes");
      setFormStatus("error");
      return;
    }

    setFormStatus("saved");
    router.refresh();
    setTimeout(() => setFormStatus("idle"), 2000);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Morning notes
        </span>
        <textarea aria-label="Pre-call, prep notes, weather check, crew status."
          value={morningNotes}
          onChange={(e) => setMorningNotes(e.target.value)}
          rows={3}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          placeholder="Pre-call, prep notes, weather check, crew status."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Lunch check notes
        </span>
        <textarea aria-label="Mid-day status, pace vs schedule, open items."
          value={lunchCheckNotes}
          onChange={(e) => setLunchCheckNotes(e.target.value)}
          rows={3}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          placeholder="Mid-day status, pace vs schedule, open items."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Wrap notes
        </span>
        <textarea aria-label="End-of-day summary, what carried over, prep notes for tomorrow."
          value={wrapNotes}
          onChange={(e) => setWrapNotes(e.target.value)}
          rows={3}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          placeholder="End-of-day summary, what carried over, prep notes for tomorrow."
        />
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={formStatus === "sending" || disabled}
          className="self-start px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
        >
          {formStatus === "sending" ? "Saving..." : "Save notes"}
        </button>
        {formStatus === "saved" && (
          <p className="text-xs text-green-300">Saved.</p>
        )}
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    </form>
  );
}
