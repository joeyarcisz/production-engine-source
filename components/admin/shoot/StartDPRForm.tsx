"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface StartDPRCallSheetOption {
  id: string;
  /** UTC calendar day, YYYY-MM-DD. Matches the key the create route stores. */
  shootDate: string;
  /** Human label built on the server so this component stays presentational. */
  label: string;
}

interface Props {
  projectId: string;
  /** Call sheets on this project that do not yet have a report for their day. */
  callSheets: StartDPRCallSheetOption[];
  /** The producer's wall-clock day, used when no call sheet is picked. */
  todayIso: string;
  /** Call sheet to preselect, when the producer arrived from one. */
  initialCallSheetId?: string;
}

const NO_CALL_SHEET = "";

/**
 * Ported from GLM Admin `components/admin/shoot/StartDPRForm.tsx` (donor commit
 * ba279ddd). `initialCallSheetId` has no donor precedent; it is here so the
 * link on the call sheet itself lands on that sheet already chosen.
 */
export default function StartDPRForm({
  projectId,
  callSheets,
  todayIso,
  initialCallSheetId,
}: Props) {
  const router = useRouter();
  const [callSheetId, setCallSheetId] = useState(() => {
    if (
      initialCallSheetId &&
      callSheets.some((c) => c.id === initialCallSheetId)
    ) {
      return initialCallSheetId;
    }
    return callSheets.length > 0 ? callSheets[0].id : NO_CALL_SHEET;
  });
  const [shootDate, setShootDate] = useState(todayIso);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = callSheets.find((c) => c.id === callSheetId) ?? null;
  const effectiveDate = selected ? selected.shootDate : shootDate;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!effectiveDate) {
      setError("Pick the shoot date first.");
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/shoot/dprs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          callSheetId: selected ? selected.id : undefined,
          shootDate: effectiveDate,
        }),
      });

      if (!res.ok) {
        const body: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Could not create the daily report.");
      }

      const dpr: { id?: string } = await res.json();
      if (!dpr.id) {
        throw new Error("Could not create the daily report.");
      }
      router.push(`/app/production/projects/${projectId}/shoot/dprs/${dpr.id}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not create the daily report.";
      setError(
        `${message} Check All DPRs for an existing report, or try Create draft report again.`,
      );
      // Only release the button on failure. On success the router is already
      // navigating to the new report and a second press would 409 on the
      // [tenantId, projectId, shootDate] unique.
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 max-w-2xl">
      <p className="text-sm text-muted">
        This creates a draft daily report. On the next page, select Start day
        when the shoot begins.
      </p>
      {callSheets.length > 0 && (
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Call sheet
          </span>
          <select
            value={callSheetId}
            onChange={(e) => setCallSheetId(e.target.value)}
            className="mt-1 w-full min-h-[44px] bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {callSheets.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
            <option value={NO_CALL_SHEET}>No call sheet, pick a date</option>
          </select>
        </label>
      )}

      {!selected && (
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Shoot date
          </span>
          <input
            aria-label="Shoot date"
            type="date"
            value={shootDate}
            onChange={(e) => setShootDate(e.target.value)}
            required
            className="mt-1 w-full min-h-[44px] bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="self-start min-h-[44px] px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {submitting ? "Creating draft..." : "Create draft report"}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}
