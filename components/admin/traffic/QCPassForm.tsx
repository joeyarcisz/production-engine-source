"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { RoundKind } from "@prisma/client";
import { ROUND_KIND_LABELS } from "@/components/admin/traffic/RoundKindChip";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  versionVariantId: string;
}

const CHECKLIST_PRESETS: Record<RoundKind, string[]> = {
  assembly: ["Story shape locked", "Performance selected", "Coverage confirmed"],
  client_creative: [
    "Creative notes addressed",
    "On brand",
    "Pacing approved",
  ],
  finish: [
    "Audio loudness within spec",
    "Captions timed correctly",
    "Final color locked",
    "Graphics + supers approved",
  ],
  release: [
    "Legal supers locked",
    "Usage dates confirmed",
    "Captions checked",
    "Delivery spec confirmed",
  ],
};

function presetChecklist(round: RoundKind): Record<string, "pending"> {
  const out: Record<string, "pending"> = {};
  for (const item of CHECKLIST_PRESETS[round]) {
    out[item] = "pending";
  }
  return out;
}

export default function QCPassForm({ versionVariantId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [round, setRound] = useState<RoundKind>("finish");
  const [reviewerName, setReviewerName] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  const items = CHECKLIST_PRESETS[round];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/traffic/qc-passes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        versionVariantId,
        round,
        reviewerName: reviewerName.trim() || undefined,
        notes: notes.trim() || undefined,
        checklist: presetChecklist(round),
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not open QC pass");
      setFormStatus("error");
      return;
    }

    setRound("finish");
    setReviewerName("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Round</span>
        <select
          value={round}
          onChange={(e) => setRound(e.target.value as RoundKind)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        >
          {(Object.keys(ROUND_KIND_LABELS) as RoundKind[]).map((k) => (
            <option key={k} value={k}>
              {ROUND_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Reviewer name (optional)</span>
        <input
          type="text"
          value={reviewerName}
          onChange={(e) => setReviewerName(e.target.value)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <div className="border border-card-border rounded p-3 bg-card">
        <p className="text-[10px] uppercase tracking-widest text-muted">
          Checklist for {ROUND_KIND_LABELS[round]} round
        </p>
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map((item) => (
            <li key={item} className="flex items-center gap-2 text-sm text-steel">
              <input
                type="checkbox"
                disabled
                aria-label={`${item} (set after the pass is opened)`}
                className="accent-steel"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10px] text-muted">
          Items start as pending. Once the pass is open, tick them off and
          record pass, fail, or waive from the Decision column on this page and
          on the QC queue.
        </p>
      </div>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Opening..." : "Open QC pass"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
