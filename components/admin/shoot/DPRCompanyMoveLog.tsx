"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";

interface CompanyMove {
  id: string;
  fromLocationId: string | null;
  toLocationId: string | null;
  fromLocation?: { id: string; name: string } | null;
  toLocation?: { id: string; name: string } | null;
  finishedAt: Date | string | null;
  arrivedAt: Date | string | null;
  restartedAt: Date | string | null;
  notes: string | null;
}

interface LocationOption {
  id: string;
  name: string;
}

interface Props {
  dprId: string;
  initialMoves: CompanyMove[];
  locations: LocationOption[];
  /** True once the report is wrapped. The server refuses the write either way. */
  disabled?: boolean;
}

function formatDateTime(value: Date | string | null): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function DPRCompanyMoveLog({
  dprId,
  initialMoves,
  locations,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [fromLocationId, setFromLocationId] = useState("");
  const [toLocationId, setToLocationId] = useState("");
  const [finishedAt, setFinishedAt] = useState("");
  const [arrivedAt, setArrivedAt] = useState("");
  const [restartedAt, setRestartedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    setFormStatus("sending");
    setError(null);

    const res = await fetch(`/api/shoot/dprs/${dprId}/company-moves`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromLocationId: fromLocationId || undefined,
        toLocationId: toLocationId || undefined,
        finishedAt: finishedAt ? new Date(finishedAt).toISOString() : undefined,
        arrivedAt: arrivedAt ? new Date(arrivedAt).toISOString() : undefined,
        restartedAt: restartedAt ? new Date(restartedAt).toISOString() : undefined,
        notes: notes || undefined,
      }),
    });

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not log company move");
      setFormStatus("error");
      return;
    }

    setFromLocationId("");
    setToLocationId("");
    setFinishedAt("");
    setArrivedAt("");
    setRestartedAt("");
    setNotes("");
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      {initialMoves.length === 0 ? (
        <EmptyState
          title="No company moves logged yet."
          detail="A company move is the whole unit relocating between two of this project's locations. Log the wrap, arrival, and restart times with the form below. Unlogged moves are the usual reason a day runs long with nothing on paper to explain it."
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {initialMoves.map((m) => (
            <li
              key={m.id}
              className="border border-card-border rounded p-3 text-sm text-steel flex flex-col gap-1"
            >
              <p>
                {m.fromLocation?.name ?? "Unknown"}{" "}
                <span className="text-muted">to</span>{" "}
                {m.toLocation?.name ?? "Unknown"}
              </p>
              <dl className="text-xs text-chrome grid grid-cols-3 gap-2">
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-muted">Wrapped</dt>
                  <dd>{formatDateTime(m.finishedAt)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-muted">Arrived</dt>
                  <dd>{formatDateTime(m.arrivedAt)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-widest text-muted">Restarted</dt>
                  <dd>{formatDateTime(m.restartedAt)}</dd>
                </div>
              </dl>
              {m.notes && <p className="text-xs text-muted italic">{m.notes}</p>}
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={submit}
        className="flex flex-col gap-3 border-t border-card-border pt-3"
      >
        <div className="flex gap-3 flex-wrap">
          <label className="block flex-1 min-w-[10rem]">
            <span className="text-[10px] uppercase tracking-widest text-muted">From</span>
            <select
              value={fromLocationId}
              onChange={(e) => setFromLocationId(e.target.value)}
              disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            >
              <option value="">Select location</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block flex-1 min-w-[10rem]">
            <span className="text-[10px] uppercase tracking-widest text-muted">To</span>
            <select
              value={toLocationId}
              onChange={(e) => setToLocationId(e.target.value)}
              disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            >
              <option value="">Select location</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex gap-3 flex-wrap">
          <label className="block flex-1 min-w-[10rem]">
            <span className="text-[10px] uppercase tracking-widest text-muted">Wrapped at</span>
            <input
              type="datetime-local"
              value={finishedAt}
              onChange={(e) => setFinishedAt(e.target.value)}
              disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            />
          </label>
          <label className="block flex-1 min-w-[10rem]">
            <span className="text-[10px] uppercase tracking-widest text-muted">Arrived at</span>
            <input
              type="datetime-local"
              value={arrivedAt}
              onChange={(e) => setArrivedAt(e.target.value)}
              disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            />
          </label>
          <label className="block flex-1 min-w-[10rem]">
            <span className="text-[10px] uppercase tracking-widest text-muted">Restarted at</span>
            <input
              type="datetime-local"
              value={restartedAt}
              onChange={(e) => setRestartedAt(e.target.value)}
              disabled={disabled}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            />
          </label>
        </div>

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
          className="self-start px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
        >
          {formStatus === "sending" ? "Logging..." : "Log company move"}
        </button>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </form>
    </div>
  );
}
