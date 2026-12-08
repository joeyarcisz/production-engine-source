"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Props {
  deliverableId: string;
  projectId: string;
}

export default function RightsWindowForm({ deliverableId, projectId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [mediaScope, setMediaScope] = useState("");
  const [territory, setTerritory] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [renewalTerms, setRenewalTerms] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!mediaScope.trim() || !territory.trim() || !startsAt || !endsAt) return;
    setFormStatus("sending");
    setError(null);

    const startIso = new Date(startsAt).toISOString();
    const endIso = new Date(endsAt).toISOString();
    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setError("End date must be after start date.");
      setFormStatus("error");
      return;
    }

    const res = await fetch("/api/traffic/rights-windows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deliverableId,
        projectId,
        mediaScope: mediaScope.trim(),
        territory: territory.trim(),
        startsAt: startIso,
        endsAt: endIso,
        renewalTerms: renewalTerms.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not open rights window");
      setFormStatus("error");
      return;
    }

    setMediaScope("");
    setTerritory("");
    setStartsAt("");
    setEndsAt("");
    setRenewalTerms("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Media scope</span>
        <input aria-label="Broadcast US, Paid social global, Web + organic social"
          type="text"
          value={mediaScope}
          onChange={(e) => setMediaScope(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Broadcast US, Paid social global, Web + organic social"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Territory</span>
        <input aria-label="US, US+CAN, Global, EU-excl-UK"
          type="text"
          value={territory}
          onChange={(e) => setTerritory(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="US, US+CAN, Global, EU-excl-UK"
        />
      </label>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[12rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Starts at</span>
          <input
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block flex-1 min-w-[12rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Ends at</span>
          <input
            type="datetime-local"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Renewal terms (optional)</span>
        <textarea
          value={renewalTerms}
          onChange={(e) => setRenewalTerms(e.target.value)}
          rows={3}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes (optional)</span>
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
        {formStatus === "sending" ? "Opening..." : "Open rights window"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
