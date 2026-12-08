"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";
import { readApiError } from "@/lib/safe-error";

interface Setup {
  id: string;
  sortOrder: number;
  plannedAt: Date | string | null;
  actualStartAt: Date | string | null;
  actualEndAt: Date | string | null;
  label: string;
  completed: boolean;
}

interface Props {
  dprId: string;
  initialSetups: Setup[];
  /** True once the report is wrapped. The server refuses the write either way. */
  disabled?: boolean;
}

interface SetupDraft {
  source: Setup;
  label: string;
  plannedAt: string;
  actualStartAt: string;
  actualEndAt: string;
  completed: boolean;
}

function toLocalInput(value: Date | string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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

export default function DPRSetupLog({
  dprId,
  initialSetups,
  disabled = false,
}: Props) {
  const router = useRouter();
  const [setups, setSetups] = useState(initialSetups);
  const sorted = [...setups].sort((a, b) => a.sortOrder - b.sortOrder);
  const [label, setLabel] = useState("");
  const [plannedAt, setPlannedAt] = useState("");
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SetupDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const requestPending = useRef(false);
  const pending = formStatus === "sending" || savingEdit;

  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => {
      if (current) setSetups(initialSetups);
    });
    return () => { current = false; };
  }, [initialSetups]);

  function acceptSetup(saved: Setup) {
    setSetups((previous) => previous.some((setup) => setup.id === saved.id)
      ? previous.map((setup) => setup.id === saved.id ? saved : setup)
      : [...previous, saved]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled) return;
    if (requestPending.current || !label.trim()) return;
    requestPending.current = true;
    setFormStatus("sending");
    setError(null);

    try {
      const nextSortOrder = sorted.length;
      const res = await fetch(`/api/shoot/dprs/${dprId}/setups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim(),
          plannedAt: plannedAt ? new Date(plannedAt).toISOString() : undefined,
          sortOrder: nextSortOrder,
        }),
      });

      if (!res.ok) {
        setError(await readApiError(res, "Could not add setup. Try again."));
        setFormStatus("error");
        return;
      }

      acceptSetup(await res.json());
      setLabel("");
      setPlannedAt("");
      setFormStatus("idle");
      router.refresh();
    } catch {
      setError("Could not confirm the new setup. Your entries are still here.");
      setFormStatus("error");
    } finally {
      requestPending.current = false;
    }
  }

  function startEdit(setup: Setup) {
    if (disabled || requestPending.current) return;
    setEditError(null);
    setEditing({
      source: setup,
      label: setup.label,
      plannedAt: toLocalInput(setup.plannedAt),
      actualStartAt: toLocalInput(setup.actualStartAt),
      actualEndAt: toLocalInput(setup.actualEndAt),
      completed: setup.completed,
    });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (disabled || requestPending.current || !editing?.label.trim()) return;
    requestPending.current = true;
    setSavingEdit(true);
    setEditError(null);
    try {
      const changes: Partial<Pick<Setup, "label" | "plannedAt" | "actualStartAt" | "actualEndAt" | "completed">> = {};
      if (editing.label !== editing.source.label) changes.label = editing.label.trim();
      if (editing.completed !== editing.source.completed) changes.completed = editing.completed;
      for (const field of ["plannedAt", "actualStartAt", "actualEndAt"] as const) {
        // Omit untouched times so minute-resolution inputs cannot round a
        // stored timestamp when only the label or completion flag changes.
        if (editing[field] !== toLocalInput(editing.source[field])) {
          changes[field] = editing[field] ? new Date(editing[field]).toISOString() : null;
        }
      }
      if (Object.keys(changes).length === 0) {
        setEditing(null);
        return;
      }
      const res = await fetch(`/api/shoot/dprs/${dprId}/setups/${editing.source.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });
      if (!res.ok) {
        setEditError(await readApiError(res, "Could not save this setup. Try again."));
        return;
      }
      acceptSetup(await res.json());
      setEditing(null);
      router.refresh();
    } catch {
      setEditError("Could not confirm the setup save. Your edit is still here.");
    } finally {
      requestPending.current = false;
      setSavingEdit(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {sorted.length === 0 ? (
        <EmptyState
          title="No setups planned yet."
          detail="A setup is one camera position on the day, and the count of them against the clock is what shows whether the day is on pace. Add each one with the form below, then mark it complete as you move on."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-steel">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-muted text-left">
                <th scope="col" className="pb-2 pr-3 font-normal">#</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Setup</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Planned</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Started</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Ended</th>
                <th scope="col" className="pb-2 pr-3 font-normal">Status</th>
                <th scope="col" className="pb-2 font-normal">Edit</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((s, idx) => (
                <tr key={s.id} className="border-t border-card-border">
                  <td className="py-2 pr-3 text-chrome">{idx + 1}</td>
                  <td className="py-2 pr-3">{s.label}</td>
                  <td className="py-2 pr-3 text-chrome">{formatDateTime(s.plannedAt)}</td>
                  <td className="py-2 pr-3 text-chrome">{formatDateTime(s.actualStartAt)}</td>
                  <td className="py-2 pr-3 text-chrome">{formatDateTime(s.actualEndAt)}</td>
                  <td className="py-2 pr-3">
                    <span className="text-[10px] uppercase tracking-widest text-muted">
                      {s.completed ? "Done" : "Open"}
                    </span>
                  </td>
                  <td className="py-2">
                    <button
                      type="button"
                      onClick={() => startEdit(s)}
                      disabled={disabled || pending || editing !== null}
                      aria-label={`Edit ${s.label}`}
                      className="min-h-[44px] text-xs text-steel underline underline-offset-4 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <form onSubmit={saveEdit} className="space-y-3 rounded border border-card-border p-3">
          <h3 className="text-sm font-[family-name:var(--font-heading)] text-steel">Edit setup</h3>
          <p className="text-xs text-muted">Record the times you observed, then mark the setup complete when finished.</p>
          <label className="block">
            <span className="text-[10px] uppercase tracking-widest text-muted">Setup label</span>
            <input
              type="text"
              value={editing.label}
              onChange={(e) => setEditing({ ...editing, label: e.target.value })}
              disabled={disabled || pending}
              required
              autoFocus
              className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel disabled:opacity-50"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            {([
              ["plannedAt", "Planned at"],
              ["actualStartAt", "Actual start"],
              ["actualEndAt", "Actual end"],
            ] as const).map(([field, title]) => (
              <label key={field} className="block min-w-0">
                <span className="text-[10px] uppercase tracking-widest text-muted">{title}</span>
                <input
                  type="datetime-local"
                  value={editing[field]}
                  onChange={(e) => setEditing({ ...editing, [field]: e.target.value })}
                  disabled={disabled || pending}
                  className="mt-1 w-full min-w-0 rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel disabled:opacity-50"
                />
              </label>
            ))}
          </div>
          <label className="flex min-h-[44px] items-center gap-2 text-sm text-steel">
            <input
              type="checkbox"
              checked={editing.completed}
              onChange={(e) => setEditing({ ...editing, completed: e.target.checked })}
              disabled={disabled || pending}
            />
            Completed
          </label>
          {editError && <p role="alert" className="text-xs text-red-400">{editError}</p>}
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={disabled || pending || !editing.label.trim()}
              className="min-h-[44px] rounded bg-steel px-3 py-2 text-xs uppercase tracking-widest text-black font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {savingEdit ? "Saving setup..." : "Save setup"}
            </button>
            <button
              type="button"
              onClick={() => { setEditing(null); setEditError(null); }}
              disabled={pending}
              className="min-h-[44px] px-3 py-2 text-xs text-muted hover:text-steel disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <form onSubmit={submit} className="flex gap-2 items-end flex-wrap border-t border-card-border pt-3">
        <label className="block flex-1 min-w-[12rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Setup label</span>
          <input aria-label="Kitchen wide on dolly, lunch counter close-up, etc."
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            disabled={disabled || pending}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
            placeholder="Kitchen wide on dolly, lunch counter close-up, etc."
          />
        </label>
        <label className="block min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Planned at</span>
          <input
            type="datetime-local"
            value={plannedAt}
            onChange={(e) => setPlannedAt(e.target.value)}
            disabled={disabled || pending}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm disabled:opacity-50"
          />
        </label>
        <button
          type="submit"
          disabled={pending || disabled || !label.trim()}
          className="px-3 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest disabled:opacity-50"
        >
          {formStatus === "sending" ? "Adding..." : "Add setup"}
        </button>
      </form>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
