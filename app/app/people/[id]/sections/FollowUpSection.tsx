"use client";

/**
 * RM Phase 1: Follow-up section on the contact card.
 *
 * Per-person reminders the producer wants to act on later. Each row is
 * one line: due-date, type pill, title, complete/snooze/delete actions.
 * Empty state collapses to a single "Add follow-up" affordance (Rule 1).
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FollowUpEntry } from "@/lib/people/detail-loader";
import { formatFollowUpDue } from "@/lib/people/follow-up-due";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

const TYPE_OPTIONS = [
  { value: "call", label: "Call" },
  { value: "email", label: "Email" },
  { value: "meet", label: "Meet" },
  { value: "send", label: "Send" },
  { value: "note", label: "Note" },
  { value: "check_in", label: "Check in" },
] as const;

const RECURRING_OPTIONS = [
  { value: 0, label: "One-shot" },
  { value: 7, label: "Weekly" },
  { value: 14, label: "Every 2 weeks" },
  { value: 30, label: "Monthly" },
  { value: 60, label: "Every 60 days" },
  { value: 90, label: "Quarterly" },
] as const;

function toLocalIso(d: Date): string {
  // <input type="date"> needs YYYY-MM-DD in local time.
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

interface Props {
  personId: string;
  initial: FollowUpEntry[];
  /**
   * The workspace's IANA zone, resolved on the server. The due-date labels are
   * computed from it rather than from the host clock so the server HTML and the
   * hydrated markup carry the same string.
   */
  timeZone: string;
}

export default function FollowUpSection({ personId, initial, timeZone }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // PE seam: purity-rule-clean clock snapshot (donor called Date.now in render).
  const [mountedAtMs] = useState(() => Date.now());
  const [title, setTitle] = useState("");
  const [type, setType] = useState<string>("call");
  const [dueAt, setDueAt] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return toLocalIso(d);
  });
  const [recurringDays, setRecurringDays] = useState<number>(0);
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const active = initial.filter((f) => !f.completedAt);
  const showCount = active.length;

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setStatus("saving");
    setError(null);
    try {
      // Send midnight local for the chosen date so "today" overdue logic
      // doesn't flip while you're still on the day.
      const dueIso = new Date(`${dueAt}T00:00:00`).toISOString();
      const res = await fetch(`/api/people/${personId}/followups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          type,
          dueAt: dueIso,
          recurringDays: recurringDays > 0 ? recurringDays : null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The follow-up could not be added. Try again.",
          ),
        );
      }
      const json = await res.json();
      if (!json.ok) {
        throw new ApiMessageError(
          typeof json.error === "string" && json.error.trim()
            ? json.error
            : "The follow-up could not be added. Try again.",
        );
      }
      setStatus("idle");
      setOpen(false);
      setTitle("");
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The follow-up could not be added. Try again."),
      );
    }
  }

  /**
   * The three row actions never bound their response and called
   * router.refresh() either way. The refresh redraws the identical row, so a
   * refused complete, snooze or delete looked exactly like the button not
   * having registered the click.
   *
   * Snooze is the one that costs something later. A follow-up the producer
   * believes is pushed a week goes on being due today, and they have stopped
   * watching it.
   *
   * onCreate directly above already reported through ApiMessageError and this
   * file's error slot; that slot lives inside the add form, which is usually
   * closed when a row action runs, so the rows get their own.
   */
  /**
   * Takes a thunk rather than a RequestInit so the method stays a literal at
   * the call site. check:fetch-methods reads the fetch call to work out which
   * verb reaches which route, and a RequestInit passed by name reads as a GET
   * to that gate, and to anyone skimming the handler.
   */
  async function runRowAction(
    id: string,
    what: string,
    run: () => Promise<Response>,
  ): Promise<boolean> {
    setBusyId(id);
    setRowError(null);
    try {
      const res = await run();
      if (!res.ok) {
        setRowError(await readApiError(res, `${what} Nothing was changed.`));
        return false;
      }
      router.refresh();
      return true;
    } catch (err) {
      setRowError(displayErrorMessage(err, `${what} Nothing was changed.`));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function onComplete(id: string) {
    await runRowAction(id, "That follow-up was not marked done.", () =>
      fetch(`/api/people/${personId}/followups/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete" }),
      }),
    );
  }

  async function onSnooze(id: string, days: number) {
    const until = new Date();
    until.setDate(until.getDate() + days);
    await runRowAction(id, "That follow-up was not snoozed and is still due.", () =>
      fetch(`/api/people/${personId}/followups/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "snooze",
          snoozeUntil: until.toISOString(),
        }),
      }),
    );
  }

  async function onDelete(id: string) {
    await runRowAction(id, "That follow-up was not deleted.", () =>
      fetch(`/api/people/${personId}/followups/${id}`, { method: "DELETE" }),
    );
  }

  // Empty + closed: tiny strip only.
  if (active.length === 0 && !open) {
    return (
      <section className="border-t border-card-border pt-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
        >
          + Add follow-up
        </button>
      </section>
    );
  }

  return (
    <section className="border-t border-card-border pt-3 space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Follow-ups {showCount > 0 ? <span className="text-steel">{showCount}</span> : null}
        </h2>
        {!open ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
          >
            + Add
          </button>
        ) : null}
      </div>

      {rowError ? (
        <p role="alert" className="text-[11px] text-red-400 pb-2">
          {rowError}
        </p>
      ) : null}

      {active.length > 0 ? (
        <ul className="divide-y divide-card-border/60">
          {active.map((f) => {
            const due = formatFollowUpDue(f.dueAt, {
              timeZone,
              now: new Date(mountedAtMs),
            });
            const snoozed =
              f.snoozeUntil && new Date(f.snoozeUntil).getTime() > mountedAtMs;
            const toneClass =
              due.tone === "overdue"
                ? "text-red-400"
                : due.tone === "soon"
                  ? "text-amber-300"
                  : "text-chrome";
            return (
              <li key={f.id} className="py-2 flex items-center gap-3 text-sm">
                <button
                  type="button"
                  onClick={() => onComplete(f.id)}
                  disabled={busyId === f.id}
                  aria-label="Mark complete"
                  title="Mark complete"
                  className="w-4 h-4 border border-card-border hover:border-steel transition-colors flex-shrink-0 disabled:opacity-40"
                />
                <span
                  className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] w-20 ${toneClass}`}
                >
                  {snoozed ? "snoozed" : due.label}
                </span>
                <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border border-card-border text-muted font-[family-name:var(--font-heading)] rounded-sm">
                  {f.type}
                </span>
                <span className="text-steel flex-1 truncate">{f.title}</span>
                {f.recurringDays ? (
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    every {f.recurringDays}d
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => onSnooze(f.id, 7)}
                  disabled={busyId === f.id}
                  className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors disabled:opacity-40"
                >
                  +7d
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(f.id)}
                  disabled={busyId === f.id}
                  className="text-[10px] uppercase tracking-widest text-muted hover:text-red-400 font-[family-name:var(--font-heading)] transition-colors disabled:opacity-40"
                >
                  Delete
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {open ? (
        <form onSubmit={onCreate} className="space-y-2 pt-2">
          <input aria-label="What do you want to remember to do?"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What do you want to remember to do?"
            required
            className="w-full bg-black/60 border border-card-border text-white text-sm px-3 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="bg-black/60 border border-card-border text-steel text-xs px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            >
              {TYPE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="bg-black/60 border border-card-border text-steel text-xs px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            />
            <select
              value={recurringDays}
              onChange={(e) => setRecurringDays(Number(e.target.value))}
              className="bg-black/60 border border-card-border text-steel text-xs px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            >
              {RECURRING_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={status === "saving"}
              className="text-[10px] uppercase tracking-widest border border-steel/60 text-steel px-3 py-1 hover:bg-steel/10 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {status === "saving" ? "Adding..." : "Add"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setError(null);
                setStatus("idle");
              }}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              Cancel
            </button>
          </div>
          {error ? <p className="text-[11px] text-red-400">{error}</p> : null}
        </form>
      ) : null}
    </section>
  );
}
