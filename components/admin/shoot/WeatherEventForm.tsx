"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  projectId: string;
  dprId?: string;
  /** True once the parent report is wrapped. The server refuses the write either way. */
  disabled?: boolean;
}

export default function WeatherEventForm({
  projectId,
  dprId,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [condition, setCondition] = useState("");
  const [impact, setImpact] = useState("");
  const [callChanged, setCallChanged] = useState(false);
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (!condition.trim()) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch("/api/shoot/weather-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        dprId: dprId ?? undefined,
        condition: condition.trim(),
        impact: impact.trim() || undefined,
        callChanged,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log weather event");
      setFormStatus("error");
      return;
    }

    setCondition("");
    setImpact("");
    setCallChanged(false);
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Condition</span>
        <input aria-label="Heavy rain, high wind, lightning, etc."
          type="text"
          value={condition}
          onChange={(e) => setCondition(e.target.value)}
          required
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel disabled:opacity-50"
          placeholder="Heavy rain, high wind, lightning, etc."
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Impact</span>
        <textarea aria-label="Lost morning natural light, exterior scenes pushed, etc."
          value={impact}
          onChange={(e) => setImpact(e.target.value)}
          rows={2}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          placeholder="Lost morning natural light, exterior scenes pushed, etc."
        />
      </label>

      <label className="flex items-center gap-2.5 text-sm text-steel cursor-pointer">
        <input
          type="checkbox"
          checked={callChanged}
          onChange={(e) => setCallChanged(e.target.checked)}
          disabled={disabled}
          className="accent-steel disabled:opacity-50"
        />
        Call time changed because of this event
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          disabled={disabled}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending" || disabled}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending" ? "Logging..." : "Log weather event"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
