"use client";

import { useCallback, useEffect, useState } from "react";
import DialogShell from "@/components/admin/DialogShell";
import { copyText } from "@/lib/clipboard";
import { formatUSD } from "@/lib/money-format";
import type { InvoiceTimecardCheck } from "@/lib/timecard-invoice-check";
import { summarizeLabor } from "@/lib/timecard-summary";
import { toClockLabel } from "@/lib/time-of-day";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

type Card = {
  id: string;
  projectCrewId: string;
  workDate: string;
  callTime: string;
  mealOutTime: string | null;
  mealInTime: string | null;
  wrapTime: string;
  miles: number | null;
  workedTenths: number;
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  guaranteeApplied: boolean;
  mealPenaltyCents: number;
  totalCents: number;
  approvedAt: string | null;
  crewSignedAt: string | null;
  crewSignedName: string | null;
  crewFlaggedAt: string | null;
  crewFlagNote: string | null;
  projectCrew: { id: string; name: string; role: string };
};

type EmailRow = {
  projectCrewId: string;
  name: string;
  email: string | null;
  unsignedDays: number;
  lastEmailedAt: string | null;
};

type EmailOutcome = "sent" | "failed" | "no_email" | "all_signed" | "not_found";

type Suggestion = {
  projectCrewId: string;
  name: string;
  role: string;
  workDate: string;
  callTime: string | null;
  wrapTime: string | null;
};

type Draft = {
  cardId: string | null;
  projectCrewId: string;
  workDate: string;
  callTime: string;
  mealOutTime: string;
  mealInTime: string;
  wrapTime: string;
  miles: string;
};

const hours = (tenths: number) => (tenths / 10).toFixed(1);
const dollars = (cents: number) => formatUSD(cents / 100);

function invoiceCheckText(check: InvoiceTimecardCheck): string {
  const pending = check.pendingDays > 0 ? ` ${check.pendingDays} more ${check.pendingDays === 1 ? "day" : "days"} not approved yet.` : "";
  const days = `${check.approvedDays} approved ${check.approvedDays === 1 ? "day" : "days"}`;
  switch (check.verdict) {
    case "unreadable_invoice":
      return "The invoice amount could not be read, so it was not checked.";
    case "no_approved_timecards":
      return `Invoice ${dollars(check.invoiceCents ?? 0)}. No approved timecards to check it against yet.${pending}`;
    case "match":
      return `Invoice matches ${days} (${dollars(check.approvedCents)}).${pending}`;
    case "over":
      return `Invoice ${dollars(check.invoiceCents ?? 0)} is ${dollars(check.differenceCents ?? 0)} more than ${days} (${dollars(check.approvedCents)}).${pending}`;
    case "under":
      return `Invoice ${dollars(check.invoiceCents ?? 0)} is ${dollars(-(check.differenceCents ?? 0))} less than ${days} (${dollars(check.approvedCents)}).${pending}`;
  }
}

const actionClasses =
  "min-h-11 px-2 text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50";
const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel placeholder:text-muted/70";
const labelClasses = "block text-[10px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]";

export default function TimecardsPanel({
  projectId,
  crew,
}: {
  projectId: string;
  crew: { id: string; name: string; role: string }[];
}) {
  const [cards, setCards] = useState<Card[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [linkNotice, setLinkNotice] = useState<{ crewId: string; message: string } | null>(null);
  const [linkError, setLinkError] = useState<{ crewId: string; message: string } | null>(null);
  const [emailRows, setEmailRows] = useState<EmailRow[]>([]);
  const [emailBusy, setEmailBusy] = useState<string | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [invoiceChecks, setInvoiceChecks] = useState<InvoiceTimecardCheck[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/production/projects/${projectId}/timecards`, { credentials: "include" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Timecards could not be loaded."));
      const data = (await res.json()) as { timecards: Card[]; suggestions: Suggestion[] };
      const emailRes = await fetch(`/api/production/projects/${projectId}/timecards/signoff-email`, {
        credentials: "include",
      });
      if (!emailRes.ok) throw new ApiMessageError(await readApiError(emailRes, "Timecards could not be loaded."));
      const emailData = (await emailRes.json()) as { rows: EmailRow[] };
      const checkRes = await fetch(`/api/production/projects/${projectId}/timecards/invoice-check`, {
        credentials: "include",
      });
      if (!checkRes.ok) throw new ApiMessageError(await readApiError(checkRes, "Timecards could not be loaded."));
      const checkData = (await checkRes.json()) as { checks: InvoiceTimecardCheck[] };
      setInvoiceChecks(checkData.checks);
      setCards(data.timecards);
      setSuggestions(data.suggestions);
      setEmailRows(emailData.rows);
      setLoadError(null);
    } catch (err) {
      setLoadError(displayErrorMessage(err, "Timecards could not be loaded."));
    } finally {
      setLoaded(true);
    }
  }, [projectId]);

  useEffect(() => {
    // Loading from the server is the external system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const openNew = (seed?: Suggestion) => {
    setFormError(null);
    setDraft({
      cardId: null,
      projectCrewId: seed?.projectCrewId ?? crew[0]?.id ?? "",
      workDate: seed?.workDate ?? new Date().toISOString().slice(0, 10),
      callTime: seed?.callTime ?? "",
      mealOutTime: "",
      mealInTime: "",
      wrapTime: seed?.wrapTime ?? "",
      miles: "",
    });
  };

  const openEdit = (card: Card) => {
    setFormError(null);
    setDraft({
      cardId: card.id,
      projectCrewId: card.projectCrewId,
      workDate: card.workDate.slice(0, 10),
      callTime: card.callTime,
      mealOutTime: card.mealOutTime ?? "",
      mealInTime: card.mealInTime ?? "",
      wrapTime: card.wrapTime,
      miles: card.miles == null ? "" : String(card.miles),
    });
  };

  const save = async () => {
    if (!draft) return;
    const miles = draft.miles.trim() ? Number(draft.miles) : null;
    if (miles != null && (!Number.isInteger(miles) || miles < 0)) {
      setFormError("Miles must be a whole number, or left empty.");
      return;
    }
    const times = {
      callTime: draft.callTime,
      mealOutTime: draft.mealOutTime || null,
      mealInTime: draft.mealInTime || null,
      wrapTime: draft.wrapTime,
      miles,
    };
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch(
        draft.cardId
          ? `/api/production/projects/${projectId}/timecards/${draft.cardId}`
          : `/api/production/projects/${projectId}/timecards`,
        {
          method: draft.cardId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(
            draft.cardId ? times : { ...times, projectCrewId: draft.projectCrewId, workDate: draft.workDate },
          ),
        },
      );
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not save the timecard. Try again."));
      setDraft(null);
      await load();
    } catch (err) {
      setFormError(displayErrorMessage(err, "Could not save the timecard. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const rowAction = async (card: Card, request: { method: "PATCH" | "DELETE"; body?: unknown }, fallback: string) => {
    setBusyId(card.id);
    setRowError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/timecards/${card.id}`, {
        method: request.method,
        headers: request.body ? { "Content-Type": "application/json" } : undefined,
        credentials: "include",
        body: request.body ? JSON.stringify(request.body) : undefined,
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, fallback));
      await load();
    } catch (err) {
      setRowError({ id: card.id, message: displayErrorMessage(err, fallback) });
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Copies the crew line's sign-off link. PE sends nothing: the producer
   * passes it on however they reach that person. The link is shown as text
   * too, since clipboard access can be refused.
   */
  const copySignoffLink = async (crewId: string) => {
    setLinkNotice(null);
    setLinkError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/timecards/signoff-link`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectCrewId: crewId }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The sign-off link could not be made."));
      const { url } = (await res.json()) as { url: string };
      // failure-honesty: silent because the link is shown as text below
      // either way; only the word "Copied" depends on the clipboard.
      const copied = await copyText(url);
      setLinkNotice({ crewId, message: copied ? `Copied: ${url}` : url });
    } catch (err) {
      setLinkError({ crewId, message: displayErrorMessage(err, "The sign-off link could not be made.") });
    }
  };

  const signoffCrew = crew.filter((line) => cards.some((card) => card.projectCrewId === line.id));
  const emailRowFor = (crewId: string) => emailRows.find((row) => row.projectCrewId === crewId);
  const bulkRecipients = emailRows.filter((row) => row.email && row.unsignedDays > 0);

  const postSignoffEmail = async (body: { projectCrewId: string } | { all: true }) => {
    const res = await fetch(`/api/production/projects/${projectId}/timecards/signoff-email`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new ApiMessageError(await readApiError(res, "The email could not be sent."));
    return ((await res.json()) as { results: { projectCrewId: string; outcome: EmailOutcome }[] }).results;
  };

  const emailOne = async (crewId: string, name: string) => {
    setEmailBusy(crewId);
    setLinkNotice(null);
    setLinkError(null);
    try {
      const [result] = await postSignoffEmail({ projectCrewId: crewId });
      const outcome = result?.outcome ?? "failed";
      if (outcome === "sent") setLinkNotice({ crewId, message: `Emailed ${name} their sign-off link.` });
      else if (outcome === "all_signed") setLinkNotice({ crewId, message: `${name} has signed every day. Nothing to send.` });
      else if (outcome === "no_email") setLinkError({ crewId, message: `Add an email to ${name}'s crew record first.` });
      else setLinkError({ crewId, message: "The email did not go out. Try again." });
      await load();
    } catch (err) {
      setLinkError({ crewId, message: displayErrorMessage(err, "The email could not be sent.") });
    } finally {
      setEmailBusy(null);
    }
  };

  const emailEveryone = async () => {
    setEmailBusy("all");
    setBulkNotice(null);
    setBulkError(null);
    try {
      const results = await postSignoffEmail({ all: true });
      const sent = results.filter((r) => r.outcome === "sent").length;
      const failed = results.length - sent;
      setBulkConfirm(false);
      if (failed > 0) {
        setBulkError(`${sent} sent, ${failed} did not go out. Try those again from their rows.`);
      } else {
        setBulkNotice(`Emailed ${sent} crew member${sent === 1 ? "" : "s"} their sign-off link.`);
      }
      await load();
    } catch (err) {
      setBulkError(displayErrorMessage(err, "The emails could not be sent."));
    } finally {
      setEmailBusy(null);
    }
  };

  const approvedTotal = cards.filter((c) => c.approvedAt).reduce((sum, c) => sum + c.totalCents, 0);
  const pendingCount = cards.filter((c) => !c.approvedAt).length;

  const summary = summarizeLabor(cards);

  return (
    <section id="project-timecards" className="border border-card-border bg-card/40 scroll-mt-40">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-card-border">
        <div>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">Timecards</h2>
          {cards.length > 0 ? (
            <p className="text-xs text-muted mt-1">
              {dollars(approvedTotal)} approved
              {pendingCount > 0 ? `, ${pendingCount} waiting for approval` : ""}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {cards.length > 0 ? (
            <a href={`/api/production/projects/${projectId}/timecards/export`} className={`${actionClasses} inline-flex items-center`}>
              Download CSV
            </a>
          ) : null}
          <button type="button" onClick={() => openNew()} disabled={crew.length === 0} className={actionClasses}>
            Log a day
          </button>
        </div>
      </header>

      {loadError ? (
        <p role="alert" className="px-4 py-3 text-xs text-red-400">
          {loadError}{" "}
          <button type="button" onClick={() => void load()} className="underline">
            Try again
          </button>
        </p>
      ) : null}

      {summary.rows.some((row) => row.approvedDays > 0) ? (
        <div className="px-4 py-3 border-b border-card-border/60">
          <p className={labelClasses}>Labor from approved timecards</p>
          <ul className="divide-y divide-card-border/40">
            {summary.rows.map((row) => (
              <li key={row.projectCrewId} className="py-2 text-xs flex flex-wrap justify-between gap-x-3">
                <span className="text-white">
                  {row.name} <span className="text-muted">{row.role}</span>
                </span>
                <span className="text-muted">
                  {row.approvedDays} {row.approvedDays === 1 ? "day" : "days"}, {hours(row.straightTenths)} ST, {hours(row.overtimeTenths)} OT,{" "}
                  {hours(row.doubleTimeTenths)} DT, <span className="text-white">{dollars(row.approvedCents)}</span>
                  {row.pendingDays > 0 ? ` (${row.pendingDays} not approved)` : ""}
                </span>
              </li>
            ))}
            <li className="py-2 text-xs flex flex-wrap justify-between gap-x-3">
              <span className="text-white">Total</span>
              <span className="text-muted">
                {summary.totals.approvedDays} {summary.totals.approvedDays === 1 ? "day" : "days"}, {hours(summary.totals.straightTenths)} ST,{" "}
                {hours(summary.totals.overtimeTenths)} OT, {hours(summary.totals.doubleTimeTenths)} DT,{" "}
                <span className="text-white">{dollars(summary.totals.approvedCents)}</span>
              </span>
            </li>
          </ul>
        </div>
      ) : null}

      {invoiceChecks.length > 0 ? (
        <div className="px-4 py-3 border-b border-card-border/60">
          <p className={labelClasses}>Crew invoices against approved timecards</p>
          <ul className="divide-y divide-card-border/40">
            {invoiceChecks.map((check) => (
              <li key={check.invoiceId} className="py-2 text-xs">
                <p className="text-white">{check.crewName}</p>
                <p className={check.verdict === "over" || check.verdict === "under" ? "text-amber-400" : "text-muted"}>
                  {invoiceCheckText(check)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="px-4 py-3 border-b border-card-border/60">
          <p className={labelClasses}>From call sheets, not logged yet</p>
          <ul className="divide-y divide-card-border/40">
            {suggestions.map((s) => (
              <li key={`${s.projectCrewId}-${s.workDate}`} className="flex items-center justify-between gap-2 py-1">
                <span className="text-sm text-chrome">
                  {s.name} <span className="text-muted">{s.workDate}</span>
                  {s.callTime ? <span className="text-muted"> call {s.callTime}</span> : null}
                </span>
                <button type="button" onClick={() => openNew(s)} className={actionClasses}>
                  Log
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {loaded && cards.length === 0 && !loadError ? (
        <p className="px-4 py-4 text-sm text-muted">
          {crew.length === 0
            ? "Add crew to this job to log their hours."
            : "No hours logged yet. Log a day to price it from the crew line's terms."}
        </p>
      ) : null}

      {signoffCrew.length > 0 ? (
        <div className="px-4 py-3 border-b border-card-border/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={labelClasses}>Crew sign-off links</p>
            {bulkRecipients.length > 0 && !bulkConfirm ? (
              <button type="button" onClick={() => setBulkConfirm(true)} className={actionClasses}>
                Email everyone with unsigned days
              </button>
            ) : null}
          </div>
          {bulkConfirm ? (
            <div className="border border-card-border p-3 my-2">
              <p className="text-sm text-chrome">
                Email a sign-off link to {bulkRecipients.length} crew member{bulkRecipients.length === 1 ? "" : "s"}:{" "}
                {bulkRecipients.map((row) => row.name).join(", ")}.
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  type="button"
                  disabled={emailBusy === "all"}
                  onClick={() => void emailEveryone()}
                  className={actionClasses}
                >
                  {emailBusy === "all" ? "Sending" : "Send"}
                </button>
                <button type="button" disabled={emailBusy === "all"} onClick={() => setBulkConfirm(false)} className={actionClasses}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {bulkError ? (
            <p role="alert" className="text-xs text-red-400">
              {bulkError}
            </p>
          ) : bulkNotice ? (
            <p role="status" className="text-xs text-muted">
              {bulkNotice}
            </p>
          ) : null}
          <ul className="divide-y divide-card-border/40">
            {signoffCrew.map((line) => {
              const row = emailRowFor(line.id);
              return (
              <li key={line.id} className="py-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-chrome">
                    {line.name}
                    {row ? (
                      <span className="block text-xs text-muted">
                        {row.unsignedDays > 0
                          ? `${row.unsignedDays} unsigned day${row.unsignedDays === 1 ? "" : "s"}`
                          : "Every day signed"}
                        {row.lastEmailedAt ? `, emailed ${row.lastEmailedAt.slice(0, 10)}` : ""}
                        {row.email ? "" : ", needs an email"}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {row?.email && row.unsignedDays > 0 ? (
                      <button
                        type="button"
                        disabled={emailBusy === line.id}
                        onClick={() => void emailOne(line.id, line.name)}
                        className={actionClasses}
                      >
                        {emailBusy === line.id ? "Sending" : "Email link"}
                      </button>
                    ) : null}
                    <button type="button" onClick={() => void copySignoffLink(line.id)} className={actionClasses}>
                      Copy link
                    </button>
                  </span>
                </div>
                {linkError?.crewId === line.id ? (
                  <p role="alert" className="text-xs text-red-400">
                    {linkError.message}
                  </p>
                ) : linkNotice?.crewId === line.id ? (
                  <p role="status" className="text-xs break-all text-muted">
                    {linkNotice.message}
                  </p>
                ) : null}
              </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {cards.length > 0 ? (
        <ul className="divide-y divide-card-border/50">
          {cards.map((card) => (
            <li key={card.id} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-sm text-white">
                  {card.projectCrew.name}
                  <span className="text-muted text-xs"> {card.projectCrew.role}</span>
                </span>
                <span className="text-sm text-white tabular-nums">{dollars(card.totalCents)}</span>
              </div>
              <p className="text-xs text-muted mt-1">
                {card.workDate.slice(0, 10)}: {toClockLabel(card.callTime)} to {toClockLabel(card.wrapTime)}
                {card.mealOutTime && card.mealInTime
                  ? `, meal ${toClockLabel(card.mealOutTime)} to ${toClockLabel(card.mealInTime)}`
                  : ""}
              </p>
              <p className="text-xs text-chrome mt-1 tabular-nums">
                {hours(card.workedTenths)} hrs: {hours(card.straightTenths)} straight
                {card.overtimeTenths > 0 ? `, ${hours(card.overtimeTenths)} at overtime` : ""}
                {card.doubleTimeTenths > 0 ? `, ${hours(card.doubleTimeTenths)} at double time` : ""}
                {card.guaranteeApplied ? ". Paid to the guarantee." : ""}
                {card.mealPenaltyCents > 0 ? `${card.guaranteeApplied ? "" : "."} Meal penalty ${dollars(card.mealPenaltyCents)}.` : ""}
              </p>
              {card.crewSignedAt ? (
                <p className="text-xs text-emerald-400 mt-1">Signed by {card.crewSignedName}</p>
              ) : card.crewFlaggedAt ? (
                <p className="text-xs text-amber-300 mt-1">Crew flagged: {card.crewFlagNote}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-1 mt-1">
                <span
                  className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${
                    card.approvedAt ? "text-emerald-500" : "text-amber-500"
                  }`}
                >
                  {card.approvedAt ? "Approved" : "Not approved"}
                </span>
                {card.approvedAt ? (
                  <button
                    type="button"
                    disabled={busyId === card.id}
                    onClick={() => void rowAction(card, { method: "PATCH", body: { action: "reopen" } }, "Could not reopen this timecard.")}
                    className={actionClasses}
                  >
                    Reopen
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyId === card.id}
                      onClick={() => void rowAction(card, { method: "PATCH", body: { action: "approve" } }, "Could not approve this timecard.")}
                      className={actionClasses}
                    >
                      Approve
                    </button>
                    <button type="button" onClick={() => openEdit(card)} className={actionClasses}>
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busyId === card.id}
                      onClick={() => void rowAction(card, { method: "DELETE" }, "Could not remove this timecard.")}
                      className={`${actionClasses} text-red-400/70`}
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
              {rowError?.id === card.id ? (
                <p role="alert" className="text-xs text-red-400 mt-1">
                  {rowError.message}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {draft ? (
        <DialogShell
          open
          onClose={() => setDraft(null)}
          title={draft.cardId ? "Edit timecard" : "Log a day"}
          description="Times are 24-hour or AM/PM. A wrap before call is the next morning. The meal is unpaid."
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="space-y-3"
          >
            {draft.cardId ? null : (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClasses}>Crew</span>
                  <select
                    value={draft.projectCrewId}
                    onChange={(e) => setDraft({ ...draft, projectCrewId: e.target.value })}
                    className={inputClasses}
                  >
                    {crew.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.role})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelClasses}>Date</span>
                  <input
                    type="date"
                    value={draft.workDate}
                    onChange={(e) => setDraft({ ...draft, workDate: e.target.value })}
                    className={inputClasses}
                  />
                </label>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  ["callTime", "Call", "07:00"],
                  ["wrapTime", "Wrap", "19:00"],
                  ["mealOutTime", "Meal out", "Optional"],
                  ["mealInTime", "Meal in", "Optional"],
                  ["miles", "Miles", "Optional"],
                ] as const
              ).map(([key, label, hint]) => (
                <label key={key} className="block">
                  <span className={labelClasses}>{label}</span>
                  <input
                    type="text"
                    inputMode={key === "miles" ? "numeric" : "text"}
                    value={draft[key]}
                    placeholder={hint}
                    onChange={(e) => {
                      setDraft({ ...draft, [key]: e.target.value });
                      setFormError(null);
                    }}
                    className={inputClasses}
                  />
                </label>
              ))}
            </div>
            {formError ? (
              <p role="alert" className="text-xs text-red-400">
                {formError}
              </p>
            ) : null}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setDraft(null)} className={actionClasses}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-11 px-5 bg-steel text-black text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </DialogShell>
      ) : null}
    </section>
  );
}
