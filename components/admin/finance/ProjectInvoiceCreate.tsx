"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatInvoiceCents } from "@/lib/invoice-display";

export type InvoiceScheduleMilestone = {
  key: string;
  label: string;
  percentBps: number;
  dueOffsetDays: number;
  amountCents: number;
  invoiced: boolean;
};

type ScheduleDraft = {
  key: string;
  label: string;
  percent: string;
  dueOffsetDays: string;
  invoiced: boolean;
};

function scheduleDrafts(
  milestones: InvoiceScheduleMilestone[],
): ScheduleDraft[] {
  if (milestones.length === 0) {
    return [
      {
        key: "milestone-1",
        label: "",
        percent: "",
        dueOffsetDays: "",
        invoiced: false,
      },
    ];
  }
  return milestones.map((milestone) => ({
    key: milestone.key,
    label: milestone.label,
    percent: String(milestone.percentBps / 100),
    dueOffsetDays: String(milestone.dueOffsetDays),
    invoiced: milestone.invoiced,
  }));
}

export default function ProjectInvoiceCreate({
  projectId,
  milestones,
  currency,
  canSchedule,
}: {
  projectId: string;
  milestones: InvoiceScheduleMilestone[];
  currency: string;
  canSchedule: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleRows, setScheduleRows] = useState<ScheduleDraft[]>(() =>
    scheduleDrafts(milestones),
  );
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const customHref = `/app/documents/new?template=client-invoice&projectId=${projectId}`;

  async function createMilestone(milestoneKey: string) {
    setPendingKey(milestoneKey);
    setError(null);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/invoices/from-action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "schedule_milestone",
            milestoneKey,
          }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        error?: string;
      };
      if (!response.ok || !data.id) {
        setError(data.error ?? "The scheduled invoice was not created. Review the budget schedule and try again.");
        return;
      }
      router.push(`/app/production/projects/${projectId}/invoicing/${data.id}`);
    } catch {
      setError("The server could not be reached. No invoice was created; try again.");
    } finally {
      setPendingKey(null);
    }
  }

  async function saveSchedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = scheduleRows.map((row) => ({
      key: row.key,
      label: row.label.trim(),
      percentBps: Math.round(Number(row.percent) * 100),
      dueOffsetDays: Number(row.dueOffsetDays),
    }));
    if (
      parsed.some(
        (row, index) =>
          !row.label ||
          !Number.isFinite(Number(scheduleRows[index].percent)) ||
          Math.abs(Number(scheduleRows[index].percent) * 100 - row.percentBps) >
            0.000001 ||
          row.percentBps <= 0 ||
          !Number.isInteger(row.dueOffsetDays) ||
          row.dueOffsetDays < 0,
      )
    ) {
      setError(
        "Each milestone needs a label, a positive percentage with at most two decimals, and a whole non-negative due-day offset.",
      );
      return;
    }
    const totalBps = parsed.reduce((sum, row) => sum + row.percentBps, 0);
    if (totalBps !== 10_000) {
      setError(`Milestone percentages must total 100%; current total is ${(totalBps / 100).toFixed(2)}%.`);
      return;
    }
    setSavingSchedule(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/budget`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            billingTermsJson: { version: 1, milestones: parsed },
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "The billing schedule could not be saved.");
        return;
      }
      setScheduleOpen(false);
      router.refresh();
    } catch {
      setError("The server could not be reached. No schedule change was saved.");
    } finally {
      setSavingSchedule(false);
    }
  }

  if (!canSchedule) {
    return (
      <section className="space-y-2 border border-card-border px-4 py-4">
        <p className="text-sm text-steel">
          Accept an estimate with a positive project value before setting the billing schedule.
        </p>
        <Link
          href={customHref}
          className="inline-block text-[10px] uppercase tracking-widest text-muted hover:text-steel"
        >
          Create a custom invoice
        </Link>
      </section>
    );
  }

  if (!open && !scheduleOpen) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setError(null);
            if (milestones.length === 0) setScheduleOpen(true);
            else setOpen(true);
          }}
          className="inline-flex min-h-10 items-center justify-center bg-steel px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
        >
          {milestones.length === 0 ? "Set billing schedule" : "New invoice"}
        </button>
        {milestones.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setScheduleRows(scheduleDrafts(milestones));
              setScheduleOpen(true);
              setError(null);
            }}
            className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
          >
            Edit schedule
          </button>
        ) : null}
        <Link
          href={customHref}
          className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
        >
          Custom invoice
        </Link>
      </div>
    );
  }

  if (scheduleOpen) {
    return (
      <section className="space-y-4 border border-card-border bg-card p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
              Billing schedule
            </h2>
            <p className="mt-1 text-xs text-muted">
              Percentages allocate the locked pre-tax project value and must total exactly 100%.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setScheduleOpen(false);
              setError(null);
            }}
            className="min-h-10 text-[10px] uppercase tracking-widest text-muted hover:text-steel"
          >
            Close
          </button>
        </div>
        <form onSubmit={saveSchedule} className="space-y-3">
          <ol className="space-y-3">
            {scheduleRows.map((row) => (
              <li key={row.key} className="grid gap-3 border border-card-border p-3 sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto] sm:items-end">
                <label className="text-xs text-muted">
                  Milestone
                  <input
                    value={row.label}
                    disabled={row.invoiced}
                    aria-describedby={
                      row.invoiced ? `milestone-${row.key}-locked` : undefined
                    }
                    onChange={(event) =>
                      setScheduleRows((current) =>
                        current.map((item) =>
                          item.key === row.key
                            ? { ...item, label: event.target.value }
                            : item,
                        ),
                      )
                    }
                    maxLength={160}
                    required
                    className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60"
                  />
                </label>
                <label className="text-xs text-muted">
                  Percent
                  <input
                    type="number"
                    min="0.01"
                    max="100"
                    step="0.01"
                    inputMode="decimal"
                    value={row.percent}
                    disabled={row.invoiced}
                    aria-describedby={
                      row.invoiced ? `milestone-${row.key}-locked` : undefined
                    }
                    onChange={(event) =>
                      setScheduleRows((current) =>
                        current.map((item) =>
                          item.key === row.key
                            ? { ...item, percent: event.target.value }
                            : item,
                        ),
                      )
                    }
                    required
                    className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm tabular-nums text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60"
                  />
                </label>
                <label className="text-xs text-muted">
                  Due days after issue
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={row.dueOffsetDays}
                    disabled={row.invoiced}
                    aria-describedby={
                      row.invoiced ? `milestone-${row.key}-locked` : undefined
                    }
                    onChange={(event) =>
                      setScheduleRows((current) =>
                        current.map((item) =>
                          item.key === row.key
                            ? { ...item, dueOffsetDays: event.target.value }
                            : item,
                        ),
                      )
                    }
                    required
                    className="mt-1 w-full border border-card-border bg-transparent px-3 py-2 text-sm tabular-nums text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60"
                  />
                </label>
                <button
                  type="button"
                  disabled={scheduleRows.length === 1 || row.invoiced}
                  onClick={() =>
                    setScheduleRows((current) =>
                      current.filter((item) => item.key !== row.key),
                    )
                  }
                  className="min-h-10 text-[10px] uppercase tracking-widest text-muted hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Remove
                </button>
                {row.invoiced ? (
                  <p
                    id={`milestone-${row.key}-locked`}
                    className="text-[10px] uppercase tracking-widest text-muted sm:col-span-4"
                  >
                    Issued milestone terms locked
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={scheduleRows.length >= 10}
              onClick={() =>
                setScheduleRows((current) => [
                  ...current,
                  {
                    key: `milestone-${crypto.randomUUID()}`,
                    label: "",
                    percent: "",
                    dueOffsetDays: "",
                    invoiced: false,
                  },
                ])
              }
              className="min-h-10 border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel hover:border-steel disabled:opacity-40"
            >
              Add milestone
            </button>
            <button
              type="submit"
              disabled={savingSchedule}
              className="min-h-10 bg-steel px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {savingSchedule ? "Saving schedule..." : "Save schedule"}
            </button>
          </div>
        </form>
        {error ? <p role="alert" className="text-xs text-red-400">{error}</p> : null}
      </section>
    );
  }

  return (
    <section className="space-y-4 border border-card-border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
            Create the next scheduled invoice
          </h2>
          <p className="mt-1 text-xs text-muted">
            Amounts come from the locked accepted budget. The final milestone carries any rounding remainder.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="min-h-10 shrink-0 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
        >
          Close
        </button>
      </div>

      {error ? (
        <p className="border-l-2 border-red-400 pl-3 text-xs text-red-400" role="alert">
          {error}
        </p>
      ) : null}

      {milestones.length === 0 ? (
        <p className="text-sm text-muted">
          No validated billing schedule is saved on the accepted budget. Add one in the Budget tab before creating a scheduled invoice.
        </p>
      ) : (
        <ol className="divide-y divide-card-border border-y border-card-border">
          {milestones.map((milestone) => (
            <li
              key={milestone.key}
              className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm text-steel">{milestone.label}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {(milestone.percentBps / 100).toFixed(
                    milestone.percentBps % 100 === 0 ? 0 : 2,
                  )}% · due {milestone.dueOffsetDays === 0 ? "on issue" : `${milestone.dueOffsetDays} days after issue`}
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 sm:justify-end">
                <span className="tabular-nums text-sm text-chrome">
                  {formatInvoiceCents(milestone.amountCents, currency)}
                </span>
                {milestone.invoiced ? (
                  <span className="border border-card-border px-2 py-1 text-[10px] uppercase tracking-widest text-muted">
                    Invoice created
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={pendingKey !== null}
                    onClick={() => createMilestone(milestone.key)}
                    className="min-h-10 bg-steel px-3 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {pendingKey === milestone.key ? "Creating invoice..." : "Create invoice"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      <p className="text-xs text-muted">
        Need a change order or reimbursement outside the accepted schedule?{" "}
        <Link href={customHref} className="text-steel hover:text-white">
          Create a custom invoice
        </Link>
        .
      </p>
      <button
        type="button"
        onClick={() => {
          setScheduleRows(scheduleDrafts(milestones));
          setOpen(false);
          setScheduleOpen(true);
          setError(null);
        }}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-steel"
      >
        Edit billing schedule
      </button>
    </section>
  );
}
