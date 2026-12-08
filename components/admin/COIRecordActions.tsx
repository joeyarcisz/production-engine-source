"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { COIStatus } from "@prisma/client";
import { canTransitionCOI } from "@/lib/hold-status-machine";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

/**
 * Front door for `PATCH /api/pre-pro/coi-records/[id]`. Renders only the
 * transitions `canTransitionCOI` allows from the record's current status, so
 * the UI cannot offer a move the route will answer with a 409. A 409 raised by
 * a stale page (another tab moved the record first) still surfaces as the
 * route's own message.
 *
 * Terminal statuses (`endorsement_issued`, `declined`) have no legal next move,
 * so this component renders nothing at all rather than a row of dead buttons.
 * The schema also still carries the legacy uppercase COIStatus values, which
 * have no entry in the transition table, so those records render nothing too.
 */

const ALL_STATUSES: COIStatus[] = [
  "requested",
  "certificate_received",
  "endorsement_pending",
  "endorsement_issued",
  "declined",
];

const ACTION_LABELS: Partial<Record<COIStatus, string>> = {
  requested: "Back to requested",
  certificate_received: "Certificate received",
  endorsement_pending: "Endorsement pending",
  endorsement_issued: "Endorsement issued",
  declined: "Declined",
};

interface Props {
  recordId: string;
  status: COIStatus;
}

export default function COIRecordActions({ recordId, status }: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [pending, setPending] = useState<COIStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const nextStatuses = ALL_STATUSES.filter((next) => canTransitionCOI(status, next));
  if (closed || nextStatuses.length === 0) return null;

  async function move(next: COIStatus) {
    setPending(next);
    setError(null);

    let res: Response;
    try {
      res = await fetch(`/api/pre-pro/coi-records/${recordId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: next,
          // The route validates dates with z.string().datetime(), so this is a
          // full ISO instant, not the date-only slice.
          ...(next === "endorsement_issued"
            ? { endorsementReceivedAt: new Date().toISOString() }
            : {}),
        }),
      });
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setPending(null);
      return;
    }

    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? "Could not update this COI");
      setPending(null);
      return;
    }

    setPending(null);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2 flex-wrap">
        {nextStatuses.map((next) => (
          <button
            key={next}
            type="button"
            onClick={() => move(next)}
            disabled={pending !== null}
            className="px-3 py-1.5 border border-card-border rounded text-[10px] uppercase tracking-widest text-steel hover:bg-white/5 disabled:opacity-50"
          >
            {pending === next ? "Saving..." : (ACTION_LABELS[next] ?? next)}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
