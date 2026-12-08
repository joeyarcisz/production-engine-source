"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import {
  COI_TRIGGER_KINDS,
  COI_TRIGGER_LABELS,
  type CoiTriggerKind,
} from "@/lib/pre-pro/coi-triggers";

/**
 * Front door for `POST /api/pre-pro/coi-requests`, which writes an
 * `InsuranceRequest`. Before this component the route had zero UI callers, so
 * the readiness engine could report the "insurance / COI request" gap on every
 * project with no way for a producer to clear it.
 *
 * Field set is exactly what `InsuranceRequest` holds: triggerKind, description,
 * notes. The model has no needed-by / deadline column and no vendor FK, so this
 * form does not offer either. A deadline goes in Notes until a column exists.
 *
 * `InsuranceRequest.triggerKind` is a plain String column here, so the allowed
 * values come from lib/pre-pro/coi-triggers, the one list this form, the create
 * route and the edit route all read. The readiness engine matches those strings
 * exactly, so a copy that drifts is a gap that never clears.
 */

interface Props {
  projectId: string;
}

export default function COIRequestForm({ projectId }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [triggerKind, setTriggerKind] = useState<CoiTriggerKind>("standard");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  if (closed) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormStatus("sending");
    setError(null);

    let res: Response;
    try {
      res = await fetch("/api/pre-pro/coi-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          triggerKind,
          description,
          notes: notes || undefined,
        }),
      });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setFormStatus("error");
      return;
    }

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not create COI request");
      setFormStatus("error");
      return;
    }

    setTriggerKind("standard");
    setDescription("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Trigger</span>
        <select
          value={triggerKind}
          onChange={(e) => setTriggerKind(e.target.value as CoiTriggerKind)}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
        >
          {COI_TRIGGER_KINDS.map((k) => (
            <option key={k} value={k}>
              {COI_TRIGGER_LABELS[k]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Who needs to be covered, and for what
        </span>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Riverfront Studios named additional insured, general liability"
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
          placeholder="Broker, date the certificate is needed by, exact wording the venue requires"
        />
      </label>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest"
      >
        {formStatus === "sending" ? "Requesting..." : "Request COI"}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}
