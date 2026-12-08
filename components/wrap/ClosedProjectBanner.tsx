"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface Props {
  projectId: string;
  /** `Project.closedAt`, ISO string. Falls back to deletedAt when null. */
  closedAt: string | null;
}

function formatClosedAt(iso: string | null): string {
  if (!iso) return "";
  // Pinned to UTC on purpose. Every other date on these wrap pages is a
  // server-rendered `toISOString().slice(0, 10)`, and this banner is a client
  // component, so a viewer-local format put two different days for the same
  // afternoon on one screen: "closed Jul 30" above "closed at 2026-07-31".
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Renders only on a closed project. Says what the closed state actually is and
 * carries the one action that changes it. A late vendor invoice after wrap is a
 * real case, so the way back has to be on the page the producer is standing on.
 *
 * The copy deliberately claims only what is enforced. The project really is out
 * of every active list (`deletedAt`), and the closeout routes really do refuse
 * a write while the project is closed (`refuseIfProjectClosed` in
 * lib/wrap-access.ts). It does not say
 * "wrap is read-only", because the other wrap mutation routes still accept a
 * direct request, and some wrap controls remain available for follow-through.
 * The banner should not assert a lock the server does not hold.
 */
export default function ClosedProjectBanner({ projectId, closedAt }: Props) {
  const router = useRouter();
  const [reopening, setReopening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closedOn = formatClosedAt(closedAt);

  async function reopen() {
    setReopening(true);
    setError(null);
    try {
      const res = await fetch(`/api/wrap/projects/${projectId}/reopen`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The project could not be reopened. Try again."),
        );
      }
      router.refresh();
    } catch (e) {
      setError(
        displayErrorMessage(e, "The project could not be reopened. Try again."),
      );
      setReopening(false);
    }
  }

  return (
    <div className="mb-6 border border-card-border rounded-md p-4 bg-card flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-[10px] uppercase tracking-widest text-[#8a6228] font-[family-name:var(--font-heading)]">
          Project closed{closedOn ? ` ${closedOn}` : ""}
        </p>
        <p className="text-xs text-chrome mt-1 max-w-xl">
          The project is out of active lists. Wrap records remain available.
          Closeouts are locked until you reopen it.
        </p>
        {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
      </div>
      <button
        type="button"
        onClick={reopen}
        disabled={reopening}
        className="shrink-0 px-4 py-2 border border-card-border text-chrome hover:text-steel rounded font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest disabled:opacity-50"
      >
        {reopening ? "Reopening..." : "Reopen project"}
      </button>
    </div>
  );
}
