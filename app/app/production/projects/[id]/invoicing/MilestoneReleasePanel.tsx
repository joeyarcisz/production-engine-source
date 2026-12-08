"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { DeliverableStatus } from "@prisma/client";
import { formatInvoiceCents } from "@/lib/invoice-display";

/**
 * Milestones released by approval. The page hands this the board it already
 * computed on the server, so there is no second load to fail: every change
 * saves, then asks the page for fresh rows.
 */

type ReleaseState = "unlinked" | "waiting" | "ready" | "invoiced";

export interface MilestoneReleaseRow {
  key: string;
  label: string;
  amountCents: number;
  deliverables: { id: string; title: string; status: DeliverableStatus }[];
  approvedCount: number;
  invoice: { id: string; number: string; statusLabel: string } | null;
  state: ReleaseState;
}

const STATE_LABELS: Record<ReleaseState, string> = {
  unlinked: "Not tied to a deliverable",
  waiting: "Waiting on approval",
  ready: "Ready to invoice",
  invoiced: "Invoiced",
};

// Typed against the enum, so a new status is a build error here, not a raw value on screen.
const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PRODUCTION: "In production",
  IN_EDIT: "In edit",
  IN_REVIEW: "In review",
  REVISION: "Revision",
  APPROVED: "Approved",
  DELIVERED: "Delivered",
};

const HEADING = "font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel";
const QUIET_BUTTON =
  "min-h-10 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:opacity-40";
const SOLID_BUTTON =
  "inline-flex min-h-10 items-center justify-center bg-steel px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:opacity-50";

export default function MilestoneReleasePanel({
  projectId,
  scheduleLocked,
  milestones,
  deliverables,
  currency,
}: {
  projectId: string;
  scheduleLocked: boolean;
  milestones: MilestoneReleaseRow[];
  deliverables: { id: string; title: string; status: DeliverableStatus }[];
  currency: string;
}) {
  const router = useRouter();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  function startEditing(row: MilestoneReleaseRow) {
    setError(null);
    setPicked(row.deliverables.map((d) => d.id));
    setEditingKey(row.key);
  }

  async function save(milestoneKey: string) {
    setBusyKey(milestoneKey);
    setErrorKey(milestoneKey);
    setError(null);
    try {
      const response = await fetch(`/api/production/projects/${projectId}/billing-milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ milestoneKey, deliverableIds: picked }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) {
        setEditingKey(null);
        router.refresh();
      } else {
        setError(data.error ?? "The change was not saved. Your ticks are still here; try again.");
      }
    } catch {
      setError("The server could not be reached. Nothing was saved; try again.");
    } finally {
      setBusyKey(null);
    }
  }

  async function createDraft(milestoneKey: string) {
    setBusyKey(milestoneKey);
    setErrorKey(milestoneKey);
    setError(null);
    try {
      const response = await fetch(`/api/production/projects/${projectId}/invoices/from-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "schedule_milestone", milestoneKey }),
      });
      const data = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
      if (response.ok && data.id) {
        router.push(`/app/production/projects/${projectId}/invoicing/${data.id}`);
      } else {
        setError(data.error ?? "The draft invoice was not created. Review the billing schedule and try again.");
      }
    } catch {
      setError("The server could not be reached. No invoice was created; try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className={HEADING}>Milestones released by approval</h2>
        <p className="mt-1 max-w-[68ch] text-xs text-muted">
          Tie a milestone to the deliverables it waits on. When the client approves all of them, its invoice is
          drafted for you. Nothing is sent until you send it.
        </p>
      </div>
      {!scheduleLocked ? (
        <p className="text-sm text-steel">Lock the accepted budget and its billing schedule to use this.</p>
      ) : deliverables.length === 0 ? (
        <p className="text-sm text-steel">Add deliverables to tie milestones to them.</p>
      ) : (
        <ol className="border-t border-card-border">
          {milestones.map((row) => {
            const editing = editingKey === row.key;
            const busy = busyKey === row.key;
            return (
              <li key={row.key} className="space-y-2 border-b border-card-border py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="text-sm text-steel">
                    {row.label}
                    <span className="ml-3 tabular-nums text-muted">{formatInvoiceCents(row.amountCents, currency)}</span>
                  </p>
                  <p className="text-xs text-steel">
                    {STATE_LABELS[row.state]}
                    {row.state === "waiting" ? (
                      <span className="text-muted">{`, ${row.approvedCount} of ${row.deliverables.length} approved`}</span>
                    ) : null}
                  </p>
                </div>
                {row.deliverables.length > 0 && !editing ? (
                  <ul className="space-y-1 text-xs text-muted">
                    {row.deliverables.map((d) => (
                      <li key={d.id}>
                        <span className="text-steel">{d.title}</span>
                        {`: ${DELIVERABLE_STATUS_LABELS[d.status]}`}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {editing ? (
                  <fieldset className="space-y-1" disabled={busy}>
                    <legend className="text-xs text-muted">{`${row.label} waits on`}</legend>
                    {deliverables.map((d) => (
                      <label key={d.id} className="flex min-h-10 items-center gap-3 text-sm text-steel">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={picked.includes(d.id)}
                          onChange={(event) =>
                            setPicked((current) =>
                              event.target.checked ? [...current, d.id] : current.filter((id) => id !== d.id),
                            )
                          }
                        />
                        <span>
                          {d.title}
                          <span className="ml-2 text-xs text-muted">{DELIVERABLE_STATUS_LABELS[d.status]}</span>
                        </span>
                      </label>
                    ))}
                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <button type="button" className={SOLID_BUTTON} onClick={() => save(row.key)}>
                        {busy ? "Saving" : "Save"}
                      </button>
                      <button type="button" className={QUIET_BUTTON} onClick={() => setEditingKey(null)}>
                        Cancel
                      </button>
                    </div>
                  </fieldset>
                ) : row.invoice ? (
                  <p className="text-xs text-muted">
                    {"On invoice "}
                    <Link
                      href={`/app/production/projects/${projectId}/invoicing/${row.invoice.id}`}
                      className="text-steel underline underline-offset-2"
                    >
                      {row.invoice.number}
                    </Link>
                    {` (${row.invoice.statusLabel}), so what it waits on can no longer change.`}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-4">
                    {row.state === "ready" ? (
                      <button type="button" className={SOLID_BUTTON} disabled={busy} onClick={() => createDraft(row.key)}>
                        {busy ? "Creating" : "Create draft invoice"}
                      </button>
                    ) : null}
                    <button type="button" className={QUIET_BUTTON} disabled={busy} onClick={() => startEditing(row)}>
                      {row.deliverables.length === 0 ? "Tie to deliverables" : "Change"}
                    </button>
                  </div>
                )}
                {error && errorKey === row.key ? (
                  <p role="alert" className="border-l-2 border-red-400 pl-3 text-xs text-red-400">
                    {error}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
