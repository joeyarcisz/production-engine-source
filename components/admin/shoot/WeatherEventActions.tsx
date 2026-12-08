"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";

/**
 * Correcting or removing one logged weather event.
 *
 * WeatherEventForm logs an event during the day and nothing could touch it
 * afterwards, while PATCH and DELETE /api/shoot/weather-events/[id] sat there
 * with no caller. These are typed on a shoot day, often on a phone between
 * setups, and they end up in the DPR the client reads and in the wrap packet.
 * A condition typed wrong, an event logged against the wrong DPR, or a "call
 * time changed" ticked by accident was permanent.
 *
 * `disabled` follows the same wrapped-DPR rule as the create form on this
 * page. The routes do not enforce that lock, so this matches the existing
 * behaviour rather than inventing a stricter one.
 */
export default function WeatherEventActions({
  eventId,
  condition,
  impact,
  callChanged,
  disabled,
}: {
  eventId: string;
  condition: string;
  impact: string | null;
  callChanged: boolean;
  /** True once the DPR is wrapped, matching WeatherEventForm. */
  disabled: boolean;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nextCondition, setNextCondition] = useState(condition);
  const [nextImpact, setNextImpact] = useState(impact ?? "");
  const [nextCallChanged, setNextCallChanged] = useState(callChanged);

  function cancel() {
    setNextCondition(condition);
    setNextImpact(impact ?? "");
    setNextCallChanged(callChanged);
    setError(null);
    setEditing(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    try {
      const response = await fetch(`/api/shoot/weather-events/${eventId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          condition: nextCondition,
          impact: nextImpact.trim() ? nextImpact : null,
          callChanged: nextCallChanged,
        }),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this weather event");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update this weather event",
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirm({
      message: `Remove the "${condition}" weather event? It stops appearing on this DPR and in the wrap packet.`,
    });
    if (!ok) return;

    setBusy("remove");
    setError(null);
    try {
      const response = await fetch(`/api/shoot/weather-events/${eventId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not remove this weather event");
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not remove this weather event",
      );
    } finally {
      setBusy(null);
    }
  }

  const linkClass =
    "font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50";
  const fieldClass =
    "w-full rounded border border-card-border bg-transparent px-2 py-1 text-sm text-steel";

  if (disabled) return null;

  if (!editing) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={linkClass}
          >
            Edit
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={remove}
            className={`${linkClass} hover:text-red-300`}
          >
            {busy === "remove" ? "Removing" : "Remove"}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        )}
        {ConfirmDialogEl}
      </div>
    );
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <input
        type="text"
        value={nextCondition}
        onChange={(event) => setNextCondition(event.target.value)}
        required
        aria-label="Condition"
        className={fieldClass}
      />
      <input
        type="text"
        value={nextImpact}
        onChange={(event) => setNextImpact(event.target.value)}
        aria-label="Impact"
        placeholder="What it cost the day (optional)"
        className={fieldClass}
      />
      <label className="flex items-center gap-2 text-xs text-chrome">
        <input
          type="checkbox"
          checked={nextCallChanged}
          onChange={(event) => setNextCallChanged(event.target.checked)}
          className="h-3.5 w-3.5 accent-[#8a9ba8]"
        />
        Call time changed
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy !== null} className={linkClass}>
          {busy === "save" ? "Saving" : "Save"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={busy !== null}
          className={linkClass}
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}
