"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import { todayIsoInBrowserZone } from "@/lib/dates";

/**
 * Moving a permit through the only three states this product recognises.
 *
 * A permit was filed and then frozen. PermitForm creates one, and nothing
 * anywhere could set `submittedAt` or `approvedAt` afterwards, so a permit
 * filed the normal way (file, then wait for the city) read "Pending" and
 * "Not submitted" forever. The PATCH route accepted both fields and had no
 * caller.
 *
 * That is not only a stale badge. `permit.approvedAt` is read by the
 * production intelligence layer: the fire-marshal and airspace blockers in
 * lib/production-intelligence/blockers, the readiness list, and the phase gate
 * in lib/production-intelligence/phase-gates. With no way to record the
 * approval, those blockers never cleared and the gate stayed shut on a job
 * whose permit was sitting approved in someone's inbox. The only workaround
 * was to delete the permit and re-file it with a back-dated approval, and
 * there was no delete control either.
 *
 * Dates, not booleans, because the schema stores instants and the readiness
 * copy quotes them back. Defaulting to today in the browser's zone matches
 * how the rest of the pre-pro forms behave.
 */
export default function PermitStatusActions({
  permitId,
  submittedAt,
  approvedAt,
  permitLabel,
}: {
  permitId: string;
  /** ISO day, or null when the step has not happened. */
  submittedAt: string | null;
  approvedAt: string | null;
  /** Names the permit in the removal confirmation. */
  permitLabel: string;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const closed = useProjectClosed();
  const [busy, setBusy] = useState<"submit" | "approve" | "remove" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  // Every action here is a write. A closed job renders none of them, same as
  // an add-form.
  if (closed) return null;

  async function patch(
    action: "submit" | "approve",
    body: Record<string, string | null>,
  ) {
    setBusy(action);
    setError(null);
    try {
      const response = await fetch(`/api/pre-pro/permits/${permitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this permit");
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update this permit",
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirm({
      message: `Remove the ${permitLabel} permit? Its requirement list goes with it, and readiness stops counting it against this project.`,
    });
    if (!ok) return;

    setBusy("remove");
    setError(null);
    try {
      const response = await fetch(`/api/pre-pro/permits/${permitId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Could not remove this permit");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not remove this permit",
      );
    } finally {
      setBusy(null);
    }
  }

  const buttonClass =
    "rounded border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {!submittedAt && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              patch("submit", { submittedAt: todayIsoInBrowserZone() })
            }
            className={buttonClass}
          >
            {busy === "submit" ? "Saving" : "Mark submitted"}
          </button>
        )}
        {!approvedAt && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              patch("approve", {
                approvedAt: todayIsoInBrowserZone(),
                // Approved without ever being marked submitted is a real
                // sequence (a walk-in, or catching up on paperwork after the
                // fact). Backfill it so the dates do not read as impossible.
                ...(submittedAt ? {} : { submittedAt: todayIsoInBrowserZone() }),
              })
            }
            className={`${buttonClass} border-steel bg-steel text-black hover:bg-white`}
          >
            {busy === "approve" ? "Saving" : "Mark approved"}
          </button>
        )}
        {approvedAt && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => patch("approve", { approvedAt: null })}
            className={buttonClass}
          >
            {busy === "approve" ? "Saving" : "Undo approval"}
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          onClick={remove}
          className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-red-300 disabled:opacity-50"
        >
          {busy === "remove" ? "Removing" : "Remove"}
        </button>
      </div>
      {!approvedAt && (
        <p className="text-[10px] text-muted">
          Marking this approved is what clears it from the project&apos;s
          readiness list and releases any phase gate waiting on the permit.
        </p>
      )}
      {error && <p className="text-xs text-red-300">{error}</p>}
      {ConfirmDialogEl}
    </div>
  );
}
