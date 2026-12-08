"use client";

/**
 * Phase 5: inline conflict warning surfaced in the BookPerson form.
 *
 * Polls /api/production/people/[id]/conflicts whenever the candidate +
 * start + end inputs are all set, and renders a compact warning row per
 * conflict. A candidate with no Person is checked with `by=crew` against the
 * crew row, which is also where the pre-pro holds page writes its holds. The
 * warning is advisory: the form's
 * Confirm button stays enabled even when conflicts exist. Producers
 * may proceed past a known conflict (e.g. when they have already
 * resolved it offline).
 *
 * Default state per Rule 5: hidden. The component returns null while
 * loading on first render or when no conflicts exist.
 */
import { useEffect, useRef, useState } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";

interface Conflict {
  id: string;
  source: "booking" | "hold";
  projectId: string;
  projectTitle: string;
  startDate: string | null;
  endDate: string | null;
  rate?: number | null;
  status?: string;
  projection: "crew" | "cast";
}

interface Props {
  personId: string | null;
  /** Checked instead of personId when the candidate has no Person yet. */
  crewMemberId: string | null;
  startDate: string;
  endDate: string;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "?";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "?";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function BookingConflictWarning({
  personId,
  crewMemberId,
  startDate,
  endDate,
}: Props) {
  const subjectId = personId ?? crewMemberId;
  const by = personId ? null : "crew";
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    if (!subjectId || !startDate) {
      const myReq = ++reqRef.current;
      Promise.resolve().then(() => {
        if (myReq !== reqRef.current) return;
        setConflicts(null);
        setError(null);
      });
      return;
    }
    const myReq = ++reqRef.current;
    const params = new URLSearchParams({ start: startDate });
    if (endDate) params.set("end", endDate);
    if (by) params.set("by", by);
    const url = `/api/production/people/${subjectId}/conflicts?${params.toString()}`;
    const controller = new AbortController();

    (async () => {
      try {
        const r = await fetch(url, {
          credentials: "include",
          signal: controller.signal,
        });
        if (!r.ok) throw new ApiMessageError(await readApiError(r, "The conflict check failed. Try again."));
        const data = (await r.json()) as { conflicts: Conflict[] };
        if (myReq !== reqRef.current) return;
        setConflicts(data.conflicts);
        setError(null);
      } catch (err) {
        if (myReq !== reqRef.current || controller.signal.aborted) return;
        setError(displayErrorMessage(err, "The conflict check failed. Try again."));
        setConflicts(null);
      }
    })();

    return () => controller.abort();
  }, [subjectId, by, startDate, endDate]);

  if (error) {
    return (
      <div className="text-[11px] text-amber-300 border border-amber-500/40 bg-amber-500/10 px-3 py-2 rounded-sm">
        Conflict check failed: {error}
      </div>
    );
  }

  if (!conflicts || conflicts.length === 0) return null;

  return (
    <div className="border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 rounded-sm space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-amber-500/60 text-amber-300 rounded-sm font-[family-name:var(--font-heading)]">
          Conflict
        </span>
        <span className="text-[10px] uppercase tracking-widest text-amber-300/80 font-[family-name:var(--font-heading)]">
          {conflicts.length} overlapping {conflicts.length === 1 ? "job" : "jobs"} on this person
        </span>
      </div>
      <ul className="space-y-1">
        {conflicts.map((c) => (
          <li key={`${c.source}:${c.id}`} className="text-[12px] text-amber-200 flex flex-wrap gap-x-2 gap-y-0.5">
            <span className="uppercase tracking-widest text-[10px] text-amber-300/80 font-[family-name:var(--font-heading)]">
              {c.source === "booking" ? "Booking" : "Hold"}
            </span>
            <span className="text-white">{c.projectTitle}</span>
            <span className="text-amber-200/80">
              {formatShortDate(c.startDate)}
              {c.endDate ? ` - ${formatShortDate(c.endDate)}` : ""}
            </span>
            {c.source === "hold" && c.status ? (
              <span className="text-amber-200/60">({c.status})</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
