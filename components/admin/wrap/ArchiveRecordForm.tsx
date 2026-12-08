"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ArchiveKind } from "@prisma/client";
import { KIND_LABELS } from "./archive-kinds";

interface Props {
  projectId: string;
}

const PRESERVE_SET_OPTIONS = [
  { value: "budget", label: "Budget" },
  { value: "cos", label: "Change orders" },
  { value: "matrix", label: "Deliverables list" },
  { value: "rights", label: "Rights" },
  { value: "schedule", label: "Schedule" },
  { value: "dprs", label: "DPRs" },
  { value: "delivery_log", label: "Delivery log" },
  { value: "masters", label: "Masters" },
  { value: "archive_note", label: "Archive note" },
] as const;

export default function ArchiveRecordForm({ projectId }: Props) {
  const router = useRouter();
  const [kind, setKind] = useState<ArchiveKind>("drive");
  const [label, setLabel] = useState("");
  const [path, setPath] = useState("");
  const [preserveSet, setPreserveSet] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  function toggle(value: string) {
    setPreserveSet((prev) =>
      prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value],
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim() || !path.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/wrap/archive-records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        kind,
        label: label.trim(),
        path: path.trim(),
        preserveSet: preserveSet.length > 0 ? preserveSet : undefined,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not record archive location");
      setFormStatus("error");
      return;
    }

    setKind("drive");
    setLabel("");
    setPath("");
    setPreserveSet([]);
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Kind
        </span>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as ArchiveKind)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        >
          {(Object.keys(KIND_LABELS) as ArchiveKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Label
        </span>
        <input aria-label="Project masters drive, Client delivery folder, etc."
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Project masters drive, Client delivery folder, etc."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Link or drive location
        </span>
        <input aria-label="https://drive.google.com/... or /Volumes/Production/archive/..."
          type="text"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="https://drive.google.com/... or /Volumes/Production/archive/..."
        />
      </label>

      <fieldset className="border border-card-border rounded p-3">
        <legend className="text-[10px] uppercase tracking-widest text-muted px-2">
          What&apos;s archived
        </legend>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {PRESERVE_SET_OPTIONS.map((opt) => {
            const checked = preserveSet.includes(opt.value);
            return (
              <label
                key={opt.value}
                className="flex items-center gap-2 text-xs text-steel"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(opt.value)}
                  className="bg-transparent border border-card-border rounded"
                />
                {opt.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Saving..." : "Record archive"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
