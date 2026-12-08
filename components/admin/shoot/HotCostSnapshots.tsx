"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatInvoiceCents } from "@/lib/invoice-display";

/**
 * Where the budget stood, on the days somebody looked.
 *
 * POST and GET /api/finance/[projectId]/hot-cost-snapshots were written, and
 * no screen called either. A HotCostSnapshot freezes the whole EFC picture
 * (estimate, committed, actual, forecast, variance, and the variance by
 * department) at a moment in time, computed by lib/efc.ts, and nothing in the
 * product could take one or read one back. The table was empty on every
 * tenant.
 *
 * The point of a snapshot is comparison: the hot-costs page shows what the
 * overage is right now, and the only way to say whether day 4 is worse than
 * day 2 is to have stood there on day 2. So capture and history ship together;
 * a capture button with no history would be a control whose output nobody can
 * see.
 *
 * Variance is the number a producer is looking for, so it leads, and it is
 * coloured: over budget is the case worth noticing.
 */

export interface HotCostSnapshotRow {
  id: string;
  /** ISO instant. Rendered by the caller's timezone rules on the server. */
  capturedAt: string;
  capturedBy: string | null;
  estimateTotalCents: number;
  committedTotalCents: number;
  actualTotalCents: number;
  forecastTotalCents: number;
  varianceTotalCents: number;
  notes: string | null;
}

export default function HotCostSnapshots({
  projectId,
  snapshots,
  disabled = false,
}: {
  projectId: string;
  snapshots: HotCostSnapshotRow[];
  /** True on a closed project: the history stays visible, capture does not. */
  disabled?: boolean;
}) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function capture() {
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/finance/${projectId}/hot-cost-snapshots`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(notes.trim() ? { notes: notes.trim() } : {}),
        },
      );
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not save this record");
      }
      setNotes("");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this record",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10">
      <h2 className="mb-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        History
      </h2>
      <p className="mb-3 text-xs text-muted">
        A record freezes where this budget stands right now: estimate,
        committed, actual, forecast and the variance between them. Take one at
        the end of a shoot day and the next one tells you whether the overage
        is growing or holding.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-[16rem] flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            What was happening (optional)
          </span>
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="End of day 2, before the weather add"
            disabled={disabled}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel disabled:opacity-50"
          />
        </label>
        <button
          type="button"
          onClick={capture}
          disabled={busy || disabled}
          className="rounded border border-steel bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50"
        >
          {busy ? "Capturing..." : "Capture"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {error}
        </p>
      )}

      {snapshots.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-md border border-card-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card-border text-left text-chrome">
                <th scope="col" className="px-4 py-2">Captured</th>
                <th scope="col" className="py-2 text-right">Variance</th>
                <th scope="col" className="py-2 text-right">Forecast</th>
                <th scope="col" className="py-2 text-right">Actual</th>
                <th scope="col" className="py-2 text-right">Committed</th>
                <th scope="col" className="py-2 pr-4">Note</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-card-border last:border-0"
                >
                  <td className="px-4 py-2 text-steel">
                    {row.capturedAt}
                    {row.capturedBy && (
                      <span className="text-muted"> · {row.capturedBy}</span>
                    )}
                  </td>
                  <td
                    className={`py-2 text-right tabular-nums ${
                      row.varianceTotalCents > 0
                        ? "text-red-300"
                        : row.varianceTotalCents < 0
                          ? "text-emerald-300"
                          : "text-steel"
                    }`}
                  >
                    {formatInvoiceCents(row.varianceTotalCents)}
                  </td>
                  <td className="py-2 text-right tabular-nums text-muted">
                    {formatInvoiceCents(row.forecastTotalCents)}
                  </td>
                  <td className="py-2 text-right tabular-nums text-muted">
                    {formatInvoiceCents(row.actualTotalCents)}
                  </td>
                  <td className="py-2 text-right tabular-nums text-muted">
                    {formatInvoiceCents(row.committedTotalCents)}
                  </td>
                  <td className="py-2 pr-4 text-xs text-chrome">
                    {row.notes ?? ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
