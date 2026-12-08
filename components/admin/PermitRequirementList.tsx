"use client";
import { useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
interface Requirement {
  id: string;
  label: string;
  completed: boolean;
  notes: string | null;
  createdAt: Date | string;
}
export default function PermitRequirementList({
  permitId,
  requirements,
}: {
  permitId: string;
  requirements: Requirement[];
}) {
  const closed = useProjectClosed();
  const [items, setItems] = useState(requirements);
  const [pending, setPending] = useState(new Set<string>());
  const [newLabel, setNewLabel] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function toggle(id: string) {
    const item = items.find((row) => row.id === id);
    if (!item) return;
    const completed = !item.completed;
    setItems((rows) =>
      rows.map((row) => (row.id === id ? { ...row, completed } : row)),
    );
    setPending((old) => new Set(old).add(id));
    const response = await fetch(`/api/pre-pro/permit-requirements/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed }),
    });
    if (!response.ok)
      setItems((rows) =>
        rows.map((row) =>
          row.id === id ? { ...row, completed: !completed } : row,
        ),
      );
    setPending((old) => {
      const next = new Set(old);
      next.delete(id);
      return next;
    });
  }
  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!newLabel.trim()) return;
    setSending(true);
    setError(null);
    const response = await fetch("/api/pre-pro/permit-requirements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permitId, label: newLabel.trim() }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not add requirement");
      setSending(false);
      return;
    }
    const created = (await response.json()) as Requirement;
    setItems((rows) => [...rows, created]);
    setNewLabel("");
    setSending(false);
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li key={item.id}>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-steel">
              <input
                type="checkbox"
                checked={item.completed}
                onChange={() => toggle(item.id)}
                disabled={closed || pending.has(item.id)}
                className="accent-steel"
              />
              <span className={item.completed ? "text-muted line-through" : ""}>
                {item.label}
              </span>
              {pending.has(item.id) && (
                <span className="text-[10px] uppercase tracking-widest text-chrome">
                  Saving...
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
      {!items.length && (
        <EmptyState
          title="No requirements added yet."
          detail="A requirement is one thing the film office wants before this permit issues: the application form, the fee, a certificate of insurance, a neighborhood notice. Type it into Add requirement below and it becomes a checkbox you tick as each one clears."
        />
      )}
      {!closed && (
        <form onSubmit={add} className="flex items-end gap-2">
          <label className="flex-1">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              Add requirement
            </span>
            <input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
              placeholder="Submit application form, pay fee, etc."
            />
          </label>
          <button
            type="submit"
            disabled={sending || !newLabel.trim()}
            className="rounded bg-steel px-3 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-black disabled:opacity-50"
          >
            {sending ? "Adding..." : "Add"}
          </button>
        </form>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
