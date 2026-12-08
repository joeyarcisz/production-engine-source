"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import {
  COI_TRIGGER_KINDS,
  COI_TRIGGER_LABELS,
  type CoiTriggerKind,
} from "@/lib/pre-pro/coi-triggers";

/**
 * Correcting or withdrawing an insurance request.
 *
 * A request was write-once. COIRequestForm creates one and nothing could edit
 * or remove it, while `PATCH` and `DELETE /api/pre-pro/coi-requests/[id]` sat
 * there with no caller. A request filed by mistake, on a location that fell
 * through, or with the wrong trigger was permanent.
 *
 * That is not cosmetic. `lib/production-intelligence/readiness` lists every
 * request with no received certificate under `blocking`, so a mistaken request
 * holds the project's insurance readiness down forever, and the only way out
 * was to invent a certificate that does not exist. The trigger matters just as
 * much in the other direction: readiness clears the drone gap only for a
 * request whose `triggerKind` is exactly "drone", so a request filed as
 * "standard" for a drone shoot reads covered while the gap stays open, and
 * there was no way to fix the value.
 *
 * Removal is offered only while no certificate has been recorded. The schema
 * cascades COIRecord on request delete, and the route refuses the same case,
 * so a certificate cannot be destroyed by tidying up requests.
 */
export default function COIRequestActions({
  requestId,
  triggerKind,
  description,
  notes,
  recordCount,
}: {
  requestId: string;
  triggerKind: string;
  description: string;
  notes: string | null;
  /** Certificates recorded against this request. Nonzero blocks removal. */
  recordCount: number;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const closed = useProjectClosed();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [trigger, setTrigger] = useState(triggerKind);
  const [text, setText] = useState(description);
  const [note, setNote] = useState(notes ?? "");

  // Edit and Withdraw are both writes. A closed job renders neither.
  if (closed) return null;

  function cancel() {
    setTrigger(triggerKind);
    setText(description);
    setNote(notes ?? "");
    setError(null);
    setEditing(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    try {
      const response = await fetch(`/api/pre-pro/coi-requests/${requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          triggerKind: trigger,
          description: text,
          notes: note.trim() ? note : null,
        }),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this request");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update this request",
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirm({
      message: `Withdraw the request for ${description}? It stops counting against this project's insurance readiness.`,
    });
    if (!ok) return;

    setBusy("remove");
    setError(null);
    try {
      const response = await fetch(`/api/pre-pro/coi-requests/${requestId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not withdraw this request");
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not withdraw this request",
      );
    } finally {
      setBusy(null);
    }
  }

  const fieldClass =
    "mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel";
  const buttonClass =
    "rounded border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50";

  if (!editing) {
    return (
      <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={buttonClass}
          >
            Edit
          </button>
          {recordCount === 0 && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={remove}
              className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-red-300 disabled:opacity-50"
            >
              {busy === "remove" ? "Withdrawing" : "Withdraw"}
            </button>
          )}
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
    <form onSubmit={save} className="flex w-full max-w-xl flex-col gap-3">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Trigger
        </span>
        <select
          value={trigger}
          onChange={(event) => setTrigger(event.target.value)}
          className={fieldClass}
        >
          {!COI_TRIGGER_KINDS.includes(triggerKind as CoiTriggerKind) && (
            // A row written before the list was enforced keeps its own value
            // as an option, so opening the editor cannot silently retype it.
            <option value={triggerKind}>{triggerKind}</option>
          )}
          {COI_TRIGGER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {COI_TRIGGER_LABELS[kind]}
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
          value={text}
          onChange={(event) => setText(event.target.value)}
          required
          className={fieldClass}
        />
      </label>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Notes
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          className={fieldClass}
        />
      </label>

      <div className="flex items-center gap-2">
        <button type="submit" disabled={busy !== null} className={buttonClass}>
          {busy === "save" ? "Saving" : "Save"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={busy !== null}
          className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50"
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
