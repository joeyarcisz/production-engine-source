"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { QCResult } from "@prisma/client";
import { revealField } from "@/lib/reveal-field";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

/**
 * Ported from GLM Admin components/admin/traffic/QCPassActions.tsx.
 *
 * Decision controls for a QC pass. Wired to `PATCH /api/traffic/qc-passes/[id]`
 * (passed | failed, and checklist writes) and
 * `POST /api/traffic/qc-passes/[id]/waive`. Before this, the checklist rendered
 * as permanently disabled checkboxes pointing at a detail view that did not
 * exist, so no QC check could ever be passed, failed, or waived.
 *
 * Which controls render mirrors the server rules exactly:
 *  - pending: pass, fail, waive. The waive route 409s unless the pass is pending.
 *  - failed:  pass only. A failed pass is re-passed after the fix, and waive is
 *             gone because the route would refuse it.
 *  - passed / waived: nothing. The result chip on the row is the whole story.
 */

interface Props {
  passId: string;
  result: QCResult;
  /** QCPass.checklist. Rendered as a collapsed walker while the pass is open. */
  checklist?: unknown;
}

const ITEM_DONE = "passed";
const ITEM_OPEN = "pending";

function normalizeChecklist(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    out[key] = typeof value === "string" ? value : String(value);
  }
  return out;
}

export default function QCPassActions({ passId, result, checklist }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiving, setWaiving] = useState(false);
  const [waivedReason, setWaivedReason] = useState("");
  const [items, setItems] = useState<Record<string, string>>(() =>
    normalizeChecklist(checklist),
  );

  if (closed) return null;
  if (result === "passed" || result === "waived") return null;

  const itemKeys = Object.keys(items);
  const doneCount = itemKeys.filter((k) => items[k] === ITEM_DONE).length;
  // Per pass: a QC page lists several of these at once.
  const waiverReasonId = `qc-waiver-reason-${passId}`;

  async function decide(next: "passed" | "failed") {
    setSending(true);
    setError(null);
    const res = await fetch(`/api/traffic/qc-passes/${passId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ result: next }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? `Could not mark the pass ${next}`);
      setSending(false);
      return;
    }
    setSending(false);
    router.refresh();
  }

  async function submitWaiver(e: React.FormEvent) {
    e.preventDefault();
    const reason = waivedReason.trim();
    if (!reason) {
      setError("A waiver needs a reason on the record.");
      revealField(document.getElementById(waiverReasonId));
      return;
    }
    setSending(true);
    setError(null);
    const res = await fetch(`/api/traffic/qc-passes/${passId}/waive`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ waivedReason: reason }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not waive the pass");
      setSending(false);
      return;
    }
    setSending(false);
    setWaiving(false);
    setWaivedReason("");
    router.refresh();
  }

  async function toggleItem(key: string) {
    const nextValue = items[key] === ITEM_DONE ? ITEM_OPEN : ITEM_DONE;
    const nextItems = { ...items, [key]: nextValue };
    setItems(nextItems);
    setError(null);
    const res = await fetch(`/api/traffic/qc-passes/${passId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklist: nextItems }),
    });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not save the checklist");
      setItems(items);
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid={`qc-actions-${passId}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => decide("passed")}
          disabled={sending}
          className="px-2.5 py-1 bg-steel text-black rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {sending ? "Saving..." : "Pass"}
        </button>
        {result === "pending" && (
          <>
            <button
              type="button"
              onClick={() => decide("failed")}
              disabled={sending}
              className="px-2.5 py-1 border border-card-border text-chrome rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] hover:text-steel disabled:opacity-50"
            >
              Fail
            </button>
            <button
              type="button"
              onClick={() => setWaiving((v) => !v)}
              disabled={sending}
              className="px-2.5 py-1 border border-card-border text-chrome rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] hover:text-steel disabled:opacity-50"
            >
              Waive
            </button>
          </>
        )}
      </div>

      {waiving && (
        <form onSubmit={submitWaiver} className="flex items-center gap-2 flex-wrap">
          <input
            id={waiverReasonId}
            type="text"
            value={waivedReason}
            onChange={(e) => setWaivedReason(e.target.value)}
            placeholder="Why this pass is waived"
            aria-label="Waiver reason"
            className="flex-1 min-w-48 bg-transparent border border-card-border rounded px-2 py-1 text-xs text-steel"
          />
          <button
            type="submit"
            disabled={sending}
            className="px-2.5 py-1 bg-steel text-black rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
          >
            Record waiver
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      {itemKeys.length > 0 && (
        <details>
          <summary className="text-[10px] uppercase tracking-widest text-muted hover:text-steel cursor-pointer">
            Checklist {doneCount}/{itemKeys.length}
          </summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {itemKeys.map((key) => (
              <li key={key} className="flex items-center gap-2 text-sm text-steel">
                <input
                  type="checkbox"
                  checked={items[key] === ITEM_DONE}
                  onChange={() => toggleItem(key)}
                  className="accent-steel"
                  id={`qc-${passId}-${key.replace(/[^a-zA-Z0-9]+/g, "-")}`}
                />
                <label
                  htmlFor={`qc-${passId}-${key.replace(/[^a-zA-Z0-9]+/g, "-")}`}
                >
                  {key}
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
