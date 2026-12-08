"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


/**
 * Call Sheet Editor section components. Each section is exported as a named
 * component so CallSheetDetailClient can compose them in the mockup's
 * 15-section order alongside layout chrome (day strip, page head, sticky
 * footer). Self-contained: each section fetches its own DB rows and handles
 * its own mutations. APIs that return [] when the underlying table is
 * missing (P2021) keep the page healthy if the migration hasn't been
 * applied yet, so producers just see empty sections in that case.
 */

import { useCallback, useEffect, useState, useMemo, type FormEvent, type ReactNode } from "react";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { useRouter } from "next/navigation";
import type { CallSheetDetail, CallSheetSummary, LocationOption, PrintableScheduleBlock, ShootDaySummary } from "@/lib/production-types";
import { toClockLabel, toTimeInputValue } from "@/lib/time-of-day";
import { formatTime } from "@/lib/printable-helpers";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";

/* ────────────────────────────────────────────────────────── Types */

interface KeyContact {
  id: string;
  role: string;
  name: string;
  phone: string | null;
  email: string | null;
}

interface CastCall {
  id: string;
  castMemberId: string | null;
  castMember: { id: string; name: string } | null;
  characterName: string | null;
  actorName: string | null;
  pickupTime: string | null;
  hmuCall: string | null;
  onSetCall: string | null;
  scenes: string | null;
  notes: string | null;
}

interface EmergencyContact { id: string; label: string; info: string; }
interface Meal { id: string; meal: string; time: string | null; vendor: string | null; notes: string | null; }
interface Vehicle { id: string; vehicle: string; assignment: string | null; driver: string | null; notes: string | null; }
interface ProductionNote { id: string; body: string; checked: boolean; }

export type SectionStatusKind = "complete" | "partial" | "empty" | "auto";
export type SectionKind = "existing" | "new";

/* ────────────────────────────────────────────────────────── Shared chrome */

export function SectionFrame({
  num,
  title,
  status,
  statusKind = "empty",
  pullStrip,
  actions,
  bodyClassName,
  failure,
  children,
}: {
  num: string;
  title: string;
  kind: SectionKind;
  status?: string;
  statusKind?: SectionStatusKind;
  pullStrip?: ReactNode;
  actions?: ReactNode;
  bodyClassName?: string;
  /** Set by useSectionFailure when this section's last read or write failed. */
  failure?: string | null;
  children: ReactNode;
}) {
  const optional = ["03", "04", "05", "07", "10", "11", "12", "13", "14", "15"].includes(num);
  const [opened, setOpened] = useState(!optional);
  const expanded = opened || !!failure;
  const sectionId = `call-sheet-section-${num}`;
  const bodyId = `${sectionId}-body`;

  useEffect(() => {
    function followSectionLink() {
      if (window.location.hash !== `#${sectionId}`) return;
      setOpened(true);
      requestAnimationFrame(() => {
        const section = document.getElementById(sectionId);
        section?.focus({ preventScroll: true });
        section?.scrollIntoView({ block: "start" });
      });
    }
    function followRepeatedSectionLink(event: MouseEvent) {
      // Native links to the current hash do not dispatch hashchange. Honor
      // their ordinary activation too, including links inside another section.
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin || destination.pathname !== window.location.pathname || destination.search !== window.location.search) return;
      if (destination.hash === window.location.hash) followSectionLink();
    }
    followSectionLink();
    window.addEventListener("hashchange", followSectionLink);
    document.addEventListener("click", followRepeatedSectionLink);
    return () => {
      window.removeEventListener("hashchange", followSectionLink);
      document.removeEventListener("click", followRepeatedSectionLink);
    };
  }, [sectionId]);
  const statusClass = (() => {
    switch (statusKind) {
      case "complete": return "text-[#3b654d] border-[#3b654d]/35";
      case "partial":  return "text-[#8a6228] border-[#8a6228]/35";
      case "auto":     return "text-[#2f6b7a] border-[#2f6b7a]/35";
      default:         return "text-muted border-card-border";
    }
  })();

  return (
    <section id={sectionId} tabIndex={-1} aria-label={title} className="scroll-mt-[20rem] sm:scroll-mt-64 border border-card-border bg-card focus:outline-none focus-visible:ring-2 focus-visible:ring-steel">
      <header className="flex items-center justify-between gap-4 px-[18px] py-3 border-b border-card-border flex-wrap">
        <div className="flex items-baseline gap-3 min-w-0 flex-wrap">
          <span className="font-mono text-[10px] text-muted/70 tracking-wide">{num}</span>
          <h2 className="text-xs uppercase tracking-[0.22em] font-bold text-steel font-[family-name:var(--font-heading)]">
            {optional ? (
              <button type="button" aria-expanded={expanded} aria-controls={bodyId} onClick={() => setOpened(!expanded)} className="min-h-9 text-left focus-visible:outline-2 focus-visible:outline-offset-4">
                {title} <span aria-hidden="true">{expanded ? "−" : "+"}</span>
              </button>
            ) : title}
          </h2>
          {status && (
            <span className={`inline-block text-[9px] uppercase tracking-[0.2em] font-[family-name:var(--font-heading)] px-[7px] py-[2px] border ${statusClass}`}>
              {status}
            </span>
          )}
        </div>
        {actions && !optional && <div className="flex items-center gap-1.5 flex-wrap">{actions}</div>}
      </header>
      <div id={bodyId} hidden={!expanded} className={bodyClassName ?? "p-4 sm:px-[18px]"}>
        {actions && optional && <div className="mb-3 flex items-center gap-1.5 flex-wrap">{actions}</div>}
        {failure && (
          <p
            role="alert"
            className="mb-3 border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
          >
            {failure}
          </p>
        )}
        {pullStrip && <div className="mb-3">{pullStrip}</div>}
        {children}
      </div>
    </section>
  );
}

/**
 * A section that can say its last read or write did not happen.
 *
 * Every handler in this file used to answer a refusal by doing nothing. The
 * shape repeated about twenty times: `if (res.ok) { ...; load(); }` with no
 * else, or a DELETE whose response was never bound at all followed by an
 * unconditional `load()`. The row came back on screen and the producer, who
 * had just deleted it, was told nothing.
 *
 * The reads were the worse half. `if (res.ok) setRows(...)` in a failed load
 * leaves `rows` empty, and these sections derive their status badge from
 * `rows.length`, so a catering read that 500s renders the word "Empty" on a
 * call sheet. Crew do not eat because a fetch failed, and the page says the
 * meal plan is blank rather than unread.
 *
 * `attempt` returns the Response on success and null on any failure, so a
 * caller reads as `const res = await attempt(...); if (!res) return;`.
 */
function useSectionFailure() {
  const [failure, setFailure] = useState<string | null>(null);
  const attempt = useCallback(
    async (what: string, run: () => Promise<Response>): Promise<Response | null> => {
      setFailure(null);
      try {
        const res = await run();
        if (res.ok) return res;
        setFailure(await readApiError(res, `${what} did not save. Nothing was changed.`));
        return null;
      } catch (err) {
        console.error("[CallSheetEditorExtras]", what, err);
        setFailure(loadFailureMessage(err, what));
        return null;
      }
    },
    [],
  );
  return { failure, attempt };
}

export function PullStrip({
  label,
  description,
  right,
  tone = "cyan",
}: {
  label: string;
  description?: string;
  right?: ReactNode;
  tone?: "cyan" | "amber" | "emerald";
}) {
  const toneClasses = {
    cyan:    { bg: "bg-[#2f6b7a]/[0.04]", border: "border-[#2f6b7a]/20", accent: "text-[#2f6b7a]" },
    amber:   { bg: "bg-[#8a6228]/[0.04]", border: "border-[#8a6228]/20", accent: "text-[#8a6228]" },
    emerald: { bg: "bg-[#3b654d]/[0.04]", border: "border-[#3b654d]/20", accent: "text-[#3b654d]" },
  }[tone];
  return (
    <div className={`flex items-center gap-2.5 px-[13px] py-[9px] border ${toneClasses.bg} ${toneClasses.border} text-[11px] text-chrome flex-wrap`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`w-3 h-3 ${toneClasses.accent} flex-shrink-0`}>
        <path d="M21 12a9 9 0 1 1-3-6.7" strokeLinecap="round" />
        <polyline points="21 4 21 11 14 11" />
      </svg>
      <b className={`${toneClasses.accent} font-[family-name:var(--font-heading)] uppercase tracking-[0.2em] text-[10px] font-semibold`}>
        {label}
      </b>
      {description && <span className="text-chrome">{description}</span>}
      {right && <div className="ml-auto flex gap-1.5">{right}</div>}
    </div>
  );
}

export function SectionAction({
  onClick,
  disabled,
  children,
  variant = "ghost",
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  variant?: "ghost" | "primary" | "cyan";
}) {
  const variantClass = variant === "primary"
    ? "bg-steel text-black border-steel hover:bg-white"
    : variant === "cyan"
    ? "border-[#2f6b7a]/40 text-[#2f6b7a] hover:bg-[#2f6b7a]/10"
    : "border-card-border text-chrome hover:text-steel hover:border-chrome";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-[9px] uppercase tracking-[0.18em] px-2.5 py-[5px] font-semibold font-[family-name:var(--font-heading)] border transition-colors disabled:opacity-50 ${variantClass}`}
    >
      {children}
    </button>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  onBlur,
  required,
  placeholder,
  hint,
  hintTone,
  type = "text",
}: {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  hintTone?: "auto" | "muted";
  type?: "text" | "date" | "time";
}) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      {label && (
        <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
          {label}
          {required ? " *" : ""}
        </label>
      )}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        required={required}
        className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome transition-colors placeholder:text-muted/60"
      />
      {hint && (
        <span className={`font-mono text-[10px] tracking-wide ${hintTone === "auto" ? "text-[#2f6b7a]" : "text-muted/70"}`}>
          {hint}
        </span>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────── Section 01: Identity & Day Meta */

export function IdentityMetaSection({
  callSheet,
  onPatchShootDate,
  dayLabel,
}: {
  callSheet: CallSheetDetail;
  onPatchShootDate: (iso: string) => Promise<void>;
  dayLabel: string;
}) {
  const [shootDate, setShootDate] = useState(callSheet.shootDate.split("T")[0]);
  const [saving, setSaving] = useState(false);

  const project = callSheet.project;
  const clientAgency = [project.clientName, project.agency].filter(Boolean).join(" · ") || "";

  async function handleBlur() {
    setSaving(true);
    try {
      await onPatchShootDate(shootDate);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionFrame
      num="01"
      title="Production & Shoot Date"
      kind="existing"
      status="Complete"
      statusKind="complete"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Production</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 truncate">{project.title}</div>
          <span className="font-mono text-[10px] tracking-wide text-[#2f6b7a]">Pulled from project</span>
        </div>
        <div className="flex flex-col gap-1 min-w-0">
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Client / Agency</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 truncate">{clientAgency || <span className="text-muted">Set on project</span>}</div>
          <span className="font-mono text-[10px] tracking-wide text-[#2f6b7a]">Pulled from project</span>
        </div>
        <FieldInput
          label="Date"
          type="date"
          value={shootDate}
          onChange={setShootDate}
          onBlur={handleBlur}
          hint={saving ? "saving…" : "Anchors the shoot day"}
          hintTone="muted"
        />
        <div className="flex flex-col gap-1 min-w-0">
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Day of Shoot</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2">{dayLabel}</div>
          <span className="font-mono text-[10px] tracking-wide text-[#2f6b7a]">Auto from the project shoot days</span>
        </div>
      </div>
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 02: General Crew Call */

const SUN_FILL_REASONS: Record<string, string> = {
  not_in_forecast_window: "Shoot date is outside the 14 day forecast window.",
  no_location: "Add a location to this call sheet first.",
  geocode_failed: "Could not place that location on a map.",
  fetch_failed: "The forecast service did not answer.",
};

export function GeneralCrewCallSection({
  callSheet,
  scheduleBlocks,
  onPatch,
}: {
  callSheet: CallSheetDetail;
  scheduleBlocks: PrintableScheduleBlock[] | null | undefined;
  onPatch: (data: Record<string, string | null>) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    callTime: callSheet.callTime ?? "",
    sunrise: callSheet.sunrise ?? "",
    sunset: callSheet.sunset ?? "",
    wrapTime: callSheet.wrapTime ?? "",
  });
  const [sunFilling, setSunFilling] = useState(false);
  const [sunNote, setSunNote] = useState<string | null>(null);

  function blurField(field: keyof typeof form, dbKey: string) {
    return () => {
      const cur = form[field];
      onPatch({ [dbKey]: cur || null });
    };
  }

  const derived = useMemo(() => {
    const blocks = scheduleBlocks ?? [];
    const firstShot = blocks.find((b) => b.blockType === "SHOT")?.startTime ?? null;
    const lunch = blocks.find((b) => b.blockType === "MEAL_BREAK")?.startTime ?? null;
    const lastBlock = blocks.length > 0 ? blocks[blocks.length - 1] : null;
    const estWrap = blocks.find((b) => b.blockType === "WRAP_LOAD_OUT")?.startTime
      ?? lastBlock?.endTime
      ?? null;
    return { firstShot, lunch, estWrap };
  }, [scheduleBlocks]);

  /**
   * Sunrise and sunset used to carry a caption claiming they filled
   * themselves from the weather sync, while no sync anywhere wrote either
   * column: the producer ran the refresh in section 04, watched the
   * forecast land, and handed the crew a safety document with no light
   * times on it. This button is the writer that caption promised. It calls
   * Open-Meteo, which needs no API key, so it works on a workspace with no
   * paid weather key configured.
   */
  async function fillSunTimes() {
    setSunFilling(true);
    setSunNote(null);
    try {
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/weather/sun`,
        { method: "POST", credentials: "include" },
      );
      if (!res.ok) {
        setSunNote("Could not reach the forecast service.");
        return;
      }
      const json = await res.json();
      if (json.ok === false) {
        setSunNote(
          SUN_FILL_REASONS[json.reason] ?? "Sun times are not available yet.",
        );
        return;
      }
      setForm((f) => ({
        ...f,
        sunrise: json.sunrise ?? f.sunrise,
        sunset: json.sunset ?? f.sunset,
      }));
      setSunNote(
        Array.isArray(json.filled) && json.filled.length > 0
          ? "Filled from Open-Meteo."
          : "Already set. Clear a field to refill it.",
      );
    } catch {
      setSunNote("Could not reach the forecast service.");
    } finally {
      setSunFilling(false);
    }
  }

  return (
    <SectionFrame
      num="02"
      title="General Crew Call"
      kind="existing"
      status="Complete"
      statusKind="complete"
      bodyClassName="p-0"
      actions={
        <>
          {sunNote && (
            <span className="font-mono text-[9px] text-[#8a6228] max-w-[220px] text-right leading-tight">
              {sunNote}
            </span>
          )}
          <SectionAction onClick={fillSunTimes} disabled={sunFilling} variant="cyan">
            {sunFilling ? "Filling…" : "Fill sun times"}
          </SectionAction>
        </>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-[minmax(180px,280px)_1fr]">
        <div className="bg-black/40 border-r border-card-border px-5 py-5">
          <label htmlFor="call-sheet-editor-extras-general-crew-call" className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">General Crew Call</label>
          {/* Stores the input's own 24-hour value, unlike sunrise and sunset
              below: lib/call-sheet-print runs callTime through formatTime,
              which prints "07:00" as 7:00 AM, and the crew list is ordered by
              this column as a raw string, where only 24-hour sorts right. */}
          <input id="call-sheet-editor-extras-general-crew-call"
            type="time"
            value={toTimeInputValue(form.callTime)}
            onChange={(e) => setForm((f) => ({ ...f, callTime: e.target.value }))}
            onBlur={blurField("callTime", "callTime")}
            className="bg-transparent border-none outline-none text-steel font-[family-name:var(--font-heading)] text-[28px] sm:text-[30px] font-bold tracking-wider pt-1 w-full"
          />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5">
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label htmlFor="call-sheet-editor-extras-sunrise" className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Sunrise</label>
            <input id="call-sheet-editor-extras-sunrise"
              type="time"
              value={toTimeInputValue(form.sunrise)}
              onChange={(e) => setForm((f) => ({ ...f, sunrise: toClockLabel(e.target.value) }))}
              onBlur={blurField("sunrise", "sunrise")}
              className="bg-transparent border-none outline-none text-steel font-[family-name:var(--font-heading)] text-sm font-semibold tracking-wider pt-1 w-full"
            />
            <div className={`font-mono text-[9px] mt-0.5 ${form.sunrise ? "text-[#2f6b7a]" : "text-[#8a6228]"}`}>
              {form.sunrise ? "prints on the crew sheet" : "blank on the crew sheet"}
            </div>
          </div>
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label htmlFor="call-sheet-editor-extras-sunset" className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Sunset</label>
            <input id="call-sheet-editor-extras-sunset"
              type="time"
              value={toTimeInputValue(form.sunset)}
              onChange={(e) => setForm((f) => ({ ...f, sunset: toClockLabel(e.target.value) }))}
              onBlur={blurField("sunset", "sunset")}
              className="bg-transparent border-none outline-none text-steel font-[family-name:var(--font-heading)] text-sm font-semibold tracking-wider pt-1 w-full"
            />
            <div className={`font-mono text-[9px] mt-0.5 ${form.sunset ? "text-[#2f6b7a]" : "text-[#8a6228]"}`}>
              {form.sunset ? "prints on the crew sheet" : "blank on the crew sheet"}
            </div>
          </div>
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">First Shot</label>
            <div className="text-steel font-[family-name:var(--font-heading)] text-sm font-semibold tracking-wider pt-1">
              {derived.firstShot ?? <span className="text-muted text-[11px] tracking-normal">from schedule</span>}
            </div>
            <div className="font-mono text-[9px] text-[#2f6b7a] mt-0.5">from schedule</div>
          </div>
          <div className="px-4 py-3.5 border-b md:border-b-0 md:border-r border-card-border">
            <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Lunch</label>
            <div className="text-steel font-[family-name:var(--font-heading)] text-sm font-semibold tracking-wider pt-1">
              {derived.lunch ?? <span className="text-muted text-[11px] tracking-normal">from schedule</span>}
            </div>
            <div className="font-mono text-[9px] text-[#2f6b7a] mt-0.5">from schedule</div>
          </div>
          <div className="px-4 py-3.5">
            <label htmlFor="call-sheet-editor-extras-est-wrap" className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Est. Wrap</label>
            <input id="call-sheet-editor-extras-est-wrap"
              type="time"
              value={toTimeInputValue(form.wrapTime)}
              onChange={(e) => setForm((f) => ({ ...f, wrapTime: e.target.value }))}
              onBlur={blurField("wrapTime", "wrapTime")}
              className="bg-transparent border-none outline-none text-steel font-[family-name:var(--font-heading)] text-sm font-semibold tracking-wider pt-1 w-full"
              placeholder={derived.estWrap ?? ""}
            />
            <div className="font-mono text-[9px] text-[#2f6b7a] mt-0.5">
              {derived.estWrap ? `schedule: ${derived.estWrap}` : "set manually"}
            </div>
          </div>
        </div>
      </div>
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 03: Key Contacts */

export function KeyContactsSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<KeyContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState({ role: "", name: "", phone: "", email: "" });
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The key contacts", () =>
        fetch(`/api/production/callsheets/${callSheetId}/key-contacts`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleSync() {
    setSyncing(true);
    try {
      // Re-sync just refreshes the list; the server-side key-contacts loader
      // surfaces project crew matches when invoked with ?seedFromCrew=1.
      const res = await attempt("The crew sync", () =>
        fetch(`/api/production/callsheets/${callSheetId}/key-contacts?seedFromCrew=1`, {
          method: "POST",
          credentials: "include",
        }),
      );
      if (res) await load();
    } finally {
      setSyncing(false);
    }
  }

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.role.trim() || !form.name.trim()) return;
    const res = await attempt("This contact", () =>
      fetch(`/api/production/callsheets/${callSheetId}/key-contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      }),
    );
    if (!res) return;
    setForm({ role: "", name: "", phone: "", email: "" });
    setAdding(false);
    load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This contact", () =>
      fetch(`/api/production/callsheets/${callSheetId}/key-contacts/${id}`, {
        method: "DELETE",
        credentials: "include",
      }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} on file` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "auto" : "empty";

  return (
    <SectionFrame
      num="03"
      title="Key Contacts"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      pullStrip={rows.length > 0 ? (
        <PullStrip
          label="Pulled from project crew"
          description={`${rows.length} contact${rows.length === 1 ? "" : "s"} identified by role · edit or remove rows below`}
          right={<SectionAction onClick={handleSync} disabled={syncing}>{syncing ? "Syncing…" : "Re-sync"}</SectionAction>}
        />
      ) : undefined}
      actions={
        <>
          <SectionAction onClick={handleSync} disabled={syncing}>{syncing ? "Syncing…" : "Sync from Crew"}</SectionAction>
          <SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Row"}</SectionAction>
        </>
      }
    >
      {rows.length > 0 && (
        <div className="border border-card-border">
          <div className="grid grid-cols-[1.2fr_1.4fr_1.2fr_1.8fr_50px] border-b border-card-border bg-black/40 px-2 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            <div className="px-2">Role</div>
            <div className="px-2">Name</div>
            <div className="px-2">Phone</div>
            <div className="px-2">Email</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1.2fr_1.4fr_1.2fr_1.8fr_50px] border-b border-card-border last:border-b-0 px-2 py-2 text-xs items-center bg-[#3b654d]/[0.02]">
              <div className="px-2">
                <span className="text-[9px] uppercase tracking-[0.18em] text-chrome border border-card-border px-[7px] py-[2px] font-[family-name:var(--font-heading)]">{r.role}</span>
              </div>
              <div className="px-2 text-steel text-sm">{r.name}</div>
              <div className="px-2 text-chrome font-mono text-[11px]">{r.phone ?? ""}</div>
              <div className="px-2 text-chrome font-mono text-[11px] break-all">{r.email ?? ""}</div>
              <div className="text-right">
                <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No key contacts yet. Sync from project crew or add a row.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 border border-card-border bg-black/40 p-3">
          <FieldInput label="Role" value={form.role} onChange={(v) => setForm({ ...form, role: v })} required />
          <ProjectPersonSearchField
            id="key-contact-name"
            label="Name"
            value={form.name}
            onChange={(v) => setForm({ ...form, name: v })}
            onSelect={(person) => setForm({ ...form, name: person.displayName })}
            inputClassName="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome transition-colors placeholder:text-muted/60"
            labelClassName="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]"
            required={true}
          />
          <FieldInput label="Phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
          <FieldInput label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
          <div className="col-span-full flex gap-2 pt-1">
            <button type="submit" className="px-3 py-1.5 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add Contact</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
          </div>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 04: Weather (3-period) */

export function WeatherSection({
  callSheetId,
  onPatch,
  initial,
  showRefresh,
}: {
  callSheetId: string;
  onPatch?: (data: Record<string, string | null>) => Promise<boolean>;
  initial?: {
    morningSummary: string | null;
    morningTemp: string | null;
    middaySummary: string | null;
    middayTemp: string | null;
    eveningSummary: string | null;
    eveningTemp: string | null;
    fetchedAt: string | null;
  };
  showRefresh: boolean;
}) {
  const [form, setForm] = useState({
    morningSummary: initial?.morningSummary ?? "",
    morningTemp: initial?.morningTemp ?? "",
    middaySummary: initial?.middaySummary ?? "",
    middayTemp: initial?.middayTemp ?? "",
    eveningSummary: initial?.eveningSummary ?? "",
    eveningTemp: initial?.eveningTemp ?? "",
  });
  const [fetchedAt, setFetchedAt] = useState<string | null>(initial?.fetchedAt ?? null);
  const [refreshing, setRefreshing] = useState(false);
  const [savingFlag, setSavingFlag] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const { failure, attempt } = useSectionFailure();
  async function persist(next: typeof form) {
    setSavingFlag(true);
    try {
      const data = {
        weatherMorningSummary: next.morningSummary || null,
        weatherMorningTemp: next.morningTemp || null,
        weatherSummary: next.middaySummary || null,
        weatherTemp: next.middayTemp || null,
        weatherEveningSummary: next.eveningSummary || null,
        weatherEveningTemp: next.eveningTemp || null,
      };
      if (onPatch) {
        await onPatch(data);
        return;
      }
      await attempt("This section", () =>
        fetch(`/api/production/callsheets/${callSheetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(data),
        }),
      );
    } finally {
      setSavingFlag(false);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/production/callsheets/${callSheetId}/weather`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (json.ok === false) {
        const messages: Record<string, string> = {
          no_key: "Tomorrow.io API key not configured.",
          no_location: "Add a location address first.",
          out_of_range: "Shoot date is outside the forecast window.",
          api_error: json.message ?? "Tomorrow.io request failed.",
        };
        setStatus(messages[json.reason] ?? "Refresh unavailable.");
        return;
      }
      setForm({
        morningSummary: json.weatherMorningSummary ?? "",
        morningTemp: json.weatherMorningTemp ?? "",
        middaySummary: json.weatherSummary ?? "",
        middayTemp: json.weatherTemp ?? "",
        eveningSummary: json.weatherEveningSummary ?? "",
        eveningTemp: json.weatherEveningTemp ?? "",
      });
      setFetchedAt(json.weatherFetchedAt ?? null);
      setStatus("Refreshed from Tomorrow.io.");
    } finally {
      setRefreshing(false);
    }
  }

  const periods: { key: "morning" | "midday" | "evening"; label: string; window: string }[] = [
    { key: "morning", label: "Morning", window: "6 AM to 11 AM" },
    { key: "midday", label: "Midday", window: "11 AM to 5 PM" },
    { key: "evening", label: "Evening", window: "5 PM to wrap" },
  ];

  const filled = [form.morningSummary, form.middaySummary, form.eveningSummary].filter(Boolean).length;
  const statusLabel = filled === 0 ? "Empty" : filled === 3 ? "Auto-fetched" : `${filled} of 3 periods`;
  const statusKind: SectionStatusKind = filled === 0 ? "empty" : filled === 3 ? "auto" : "partial";

  return (
    <SectionFrame
      num="04"
      title="Weather Forecast"
      kind="new"
      status={statusLabel}
      statusKind={statusKind}
      failure={failure}
      pullStrip={fetchedAt ? (
        <PullStrip
          label="Fetched · Tomorrow.io"
          description={`last refresh ${new Date(fetchedAt).toLocaleString()}`}
          tone="cyan"
        />
      ) : undefined}
      actions={showRefresh ? (
        <SectionAction onClick={handleRefresh} disabled={refreshing} variant="cyan">
          {refreshing ? "Refreshing…" : "Refresh weather"}
        </SectionAction>
      ) : undefined}
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {periods.map((p) => (
          <div key={p.key}>
            <div className="font-[family-name:var(--font-heading)] uppercase tracking-[0.22em] text-[10px] text-[#8a6228] mb-2">
              {p.label} · {p.window}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FieldInput
                label="Temp"
                value={form[`${p.key}Temp` as const]}
                onChange={(v) => setForm({ ...form, [`${p.key}Temp`]: v })}
                onBlur={() => persist(form)}
                placeholder="64° → 78°F"
              />
              <FieldInput
                label="Conditions"
                value={form[`${p.key}Summary` as const]}
                onChange={(v) => setForm({ ...form, [`${p.key}Summary`]: v })}
                onBlur={() => persist(form)}
                placeholder="Clear, light haze"
              />
            </div>
          </div>
        ))}
      </div>
      {(status || savingFlag) && (
        <div className="mt-3 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {savingFlag && <span className="text-muted">saving…</span>}
          {status && (
            <span className={status.startsWith("Refreshed") ? "text-[#3b654d]" : "text-[#8a6228]"}>
              {status}
            </span>
          )}
        </div>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 05: Nearest Hospital */

export function HospitalSection({
  callSheetId,
  onPatch,
  initial,
  showLookup,
}: {
  callSheetId: string;
  onPatch?: (data: Record<string, string | null>) => Promise<boolean>;
  initial?: { name: string | null; address: string | null; phone: string | null; distance: string | null };
  showLookup: boolean;
}) {
  const [form, setForm] = useState({
    name: initial?.name ?? "",
    address: initial?.address ?? "",
    phone: initial?.phone ?? "",
    distance: initial?.distance ?? "",
  });
  const [savingFlag, setSavingFlag] = useState(false);
  const [looking, setLooking] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const { failure, attempt } = useSectionFailure();
  async function persist(next: typeof form) {
    setSavingFlag(true);
    try {
      const data = {
        hospitalName: next.name,
        hospitalAddress: next.address,
        hospitalPhone: next.phone,
        hospitalDistance: next.distance,
      };
      if (onPatch) {
        await onPatch(data);
        return;
      }
      await attempt("This section", () =>
        fetch(`/api/production/callsheets/${callSheetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(data),
        }),
      );
    } finally {
      setSavingFlag(false);
    }
  }

  async function handleLookup() {
    setLooking(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/production/callsheets/${callSheetId}/hospital`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (json.ok === false) {
        const messages: Record<string, string> = {
          no_key: "Google Maps API key not configured.",
          no_location: "Add a location address first.",
          no_results: "No hospital found near this location.",
          api_error: json.message ?? "Google Maps request failed.",
        };
        setStatus(messages[json.reason] ?? "Lookup unavailable.");
        return;
      }
      const next = {
        name: json.hospitalName ?? "",
        address: json.hospitalAddress ?? "",
        phone: json.hospitalPhone ?? "",
        distance: json.hospitalDistance ?? "",
      };
      setForm(next);
      setStatus("Nearest hospital resolved.");
    } finally {
      setLooking(false);
    }
  }

  const filled = [form.name, form.address, form.phone, form.distance].filter(Boolean).length;
  const statusLabel = filled === 0 ? "Empty" : filled === 4 ? "Auto-derived" : `${filled} of 4 fields`;
  const statusKind: SectionStatusKind = filled === 0 ? "empty" : filled === 4 ? "auto" : "partial";

  return (
    <SectionFrame
      num="05"
      title="Nearest Hospital"
      kind="new"
      status={statusLabel}
      statusKind={statusKind}
      failure={failure}
      pullStrip={filled > 0 ? (
        <PullStrip
          label="Auto-derived from primary location"
          description="Google Places nearest emergency room"
          tone="cyan"
        />
      ) : undefined}
      actions={showLookup ? (
        <SectionAction onClick={handleLookup} disabled={looking} variant="cyan">
          {looking ? "Searching…" : "Search hospitals near set"}
        </SectionAction>
      ) : undefined}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <FieldInput label="Hospital" value={form.name} onChange={(v) => setForm({ ...form, name: v })} onBlur={() => persist(form)} />
        <div className="sm:col-span-2">
          <FieldInput label="Address" value={form.address} onChange={(v) => setForm({ ...form, address: v })} onBlur={() => persist(form)} />
        </div>
        <FieldInput label="Phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} onBlur={() => persist(form)} />
        <FieldInput label="Drive Distance" value={form.distance} onChange={(v) => setForm({ ...form, distance: v })} onBlur={() => persist(form)} placeholder="4.2 mi" />
      </div>
      {(status || savingFlag) && (
        <div className="mt-3 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {savingFlag && <span className="text-muted">saving…</span>}
          {status && (
            <span className={status.startsWith("Nearest") ? "text-[#3b654d]" : "text-[#8a6228]"}>{status}</span>
          )}
        </div>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 07: Cast */

export function CastCallsSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<CastCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    characterName: "",
    actorName: "",
    pickupTime: "",
    hmuCall: "",
    onSetCall: "",
    scenes: "",
    notes: "",
  });
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The cast calls", () =>
        fetch(`/api/production/callsheets/${callSheetId}/cast-calls`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.actorName.trim() && !form.characterName.trim()) return;
    const res = await attempt("This cast call", () =>
      fetch(`/api/production/callsheets/${callSheetId}/cast-calls`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      }),
    );
    if (!res) return;
    setForm({ characterName: "", actorName: "", pickupTime: "", hmuCall: "", onSetCall: "", scenes: "", notes: "" });
    setAdding(false);
    load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This cast call", () =>
      fetch(`/api/production/callsheets/${callSheetId}/cast-calls/${id}`, {
        method: "DELETE",
        credentials: "include",
      }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} on call` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "auto" : "empty";

  return (
    <SectionFrame
      num="07"
      title="Cast"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      pullStrip={rows.length > 0 ? (
        <PullStrip
          label="Pulled from project cast"
          description={`${rows.length} on call · per-day fields added below`}
        />
      ) : undefined}
      actions={<SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Add Cast Row"}</SectionAction>}
    >
      {rows.length > 0 && (
        <div className="border border-card-border overflow-x-auto">
          <div className="grid grid-cols-[1.1fr_1.2fr_.8fr_.8fr_.8fr_.8fr_1.2fr_50px] border-b border-card-border bg-black/40 px-2 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] min-w-[720px]">
            <div className="px-2">Character</div>
            <div className="px-2">Actor</div>
            <div className="px-2">Pickup</div>
            <div className="px-2">HMU</div>
            <div className="px-2">On Set</div>
            <div className="px-2">Scenes</div>
            <div className="px-2">Notes</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1.1fr_1.2fr_.8fr_.8fr_.8fr_.8fr_1.2fr_50px] border-b border-card-border last:border-b-0 px-2 py-2 text-xs items-center min-w-[720px]">
              <div className="px-2 text-steel">{r.characterName ?? ""}</div>
              <div className="px-2 text-steel">{r.actorName ?? r.castMember?.name ?? ""}</div>
              <div className="px-2 text-chrome font-mono text-[11px]">{r.pickupTime ?? ""}</div>
              <div className="px-2 text-chrome font-mono text-[11px]">{r.hmuCall ?? ""}</div>
              <div className="px-2 text-chrome font-mono text-[11px]">{r.onSetCall ?? ""}</div>
              <div className="px-2 text-chrome">{r.scenes ?? ""}</div>
              <div className="px-2 text-chrome">{r.notes ?? ""}</div>
              <div className="text-right">
                <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No cast yet. Add talent on the project, or add a row here.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 border border-card-border bg-black/40 p-3">
          <FieldInput label="Character" value={form.characterName} onChange={(v) => setForm({ ...form, characterName: v })} />
          <ProjectPersonSearchField
            id="cast-call-actor"
            label="Actor"
            value={form.actorName}
            onChange={(v) => setForm({ ...form, actorName: v })}
            onSelect={(person) => setForm({ ...form, actorName: person.displayName })}
            inputClassName="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome transition-colors placeholder:text-muted/60"
            labelClassName="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]"
          />
          <FieldInput label="Pickup" value={form.pickupTime} onChange={(v) => setForm({ ...form, pickupTime: v })} placeholder="6:30 AM" />
          <FieldInput label="HMU Call" value={form.hmuCall} onChange={(v) => setForm({ ...form, hmuCall: v })} placeholder="7:00 AM" />
          <FieldInput label="On Set" value={form.onSetCall} onChange={(v) => setForm({ ...form, onSetCall: v })} placeholder="8:00 AM" />
          <FieldInput label="Scenes" value={form.scenes} onChange={(v) => setForm({ ...form, scenes: v })} placeholder="Sh 01, 02" />
          <div className="sm:col-span-2"><FieldInput label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} /></div>
          <div className="col-span-full flex gap-2 pt-1">
            <button type="submit" className="px-3 py-1.5 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add Cast</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
          </div>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 09: Locations */

export function LocationsSection({
  primaryLocationId,
  primaryLocationName,
  primaryLocationAddress,
  parkingNotes,
  projectId,
  projectLocations,
  onPatch,
}: {
  primaryLocationId: string | null;
  primaryLocationName: string | null;
  primaryLocationAddress: string | null;
  parkingNotes: string | null;
  projectId: string;
  projectLocations: LocationOption[];
  onPatch: (data: Record<string, string | null>) => Promise<boolean>;
}) {
  const [parking, setParking] = useState(parkingNotes ?? "");
  const primary = useMemo(() => {
    if (primaryLocationId) return projectLocations.find((l) => l.id === primaryLocationId) ?? null;
    return null;
  }, [primaryLocationId, projectLocations]);

  const secondaries = useMemo(() => {
    return projectLocations.filter((l) => l.id !== primaryLocationId);
  }, [projectLocations, primaryLocationId]);

  const total = projectLocations.length || (primaryLocationName ? 1 : 0);
  const statusLabel = total === 0 ? "Empty" : `${total} attached`;
  const statusKind: SectionStatusKind = total === 0 ? "empty" : "complete";

  const primaryAddress = primary?.address ?? primaryLocationAddress ?? null;
  const primaryName = primary?.name ?? primaryLocationName ?? null;

  return (
    <SectionFrame
      num="09"
      title="Locations"
      kind="new"
      status={statusLabel}
      statusKind={statusKind}
      pullStrip={total > 0 ? (
        <PullStrip
          label="Locations on this call sheet"
          description="Pulled from project locations · per-call-sheet parking lives here"
        />
      ) : undefined}
      actions={
        <>
          <a
            href={`/app/production/projects/${projectId}/locations`}
            className="text-[9px] uppercase tracking-[0.18em] text-chrome hover:text-steel border border-card-border hover:border-chrome px-2.5 py-[5px] font-semibold font-[family-name:var(--font-heading)] transition-colors"
          >
            Manage in Locations
          </a>
        </>
      }
    >
      {total === 0 ? (
        <p className="text-xs text-muted">No locations attached. Add locations on the project, then set a primary on the call sheet.</p>
      ) : (
        <div className="grid gap-4">
          {primaryName && (
            <div className="border border-card-border p-4">
              <div className="flex justify-between items-baseline mb-2 flex-wrap gap-2">
                <div className="font-[family-name:var(--font-heading)] uppercase tracking-wider text-sm text-steel font-bold">{primaryName}</div>
                <span className="text-[9px] uppercase tracking-[0.18em] text-[#3b654d] border border-[#3b654d]/40 px-[7px] py-[2px] font-[family-name:var(--font-heading)]">Primary</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">Address</label>
                  <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 mt-1 truncate">
                    {primaryAddress ?? <span className="text-muted">Add on project</span>}
                  </div>
                </div>
                <FieldInput
                  label="Parking · Basecamp · Load-In"
                  value={parking}
                  onChange={setParking}
                  onBlur={() => {
                    onPatch({ parkingNotes: parking || null });
                  }}
                  placeholder="South lot · 20 spaces · trucks east curb"
                />
              </div>
            </div>
          )}
          {secondaries.length > 0 && (
            <div className="border border-card-border">
              <div className="grid grid-cols-[1.4fr_2fr_auto] border-b border-card-border bg-black/40 px-3 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
                <div>Location</div>
                <div>Address</div>
                <div />
              </div>
              {secondaries.map((l) => (
                <div key={l.id} className="grid grid-cols-[1.4fr_2fr_auto] border-b border-card-border last:border-b-0 px-3 py-2 text-xs items-center">
                  <div className="text-steel">{l.name}</div>
                  <div className="text-chrome">{[l.address, l.city, l.state].filter(Boolean).join(", ")}</div>
                  <div>
                    <span className="text-[9px] uppercase tracking-[0.18em] text-chrome border border-card-border px-[7px] py-[2px] font-[family-name:var(--font-heading)]">Secondary</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 10: Equipment Notes */

export function EquipmentNotesSection({
  callSheetId,
  onPatch,
  initial,
}: {
  callSheetId: string;
  onPatch?: (data: Record<string, string | null>) => Promise<boolean>;
  initial?: {
    camera: string | null;
    lighting: string | null;
    grip: string | null;
    specialty: string | null;
    arriving: string | null;
    returning: string | null;
    notes: string | null;
  };
}) {
  const [form, setForm] = useState({
    camera: initial?.camera ?? "",
    lighting: initial?.lighting ?? "",
    grip: initial?.grip ?? "",
    specialty: initial?.specialty ?? "",
    arriving: initial?.arriving ?? "",
    returning: initial?.returning ?? "",
    notes: initial?.notes ?? "",
  });
  const [savingFlag, setSavingFlag] = useState(false);

  const { failure, attempt } = useSectionFailure();
  async function persist(next: typeof form) {
    setSavingFlag(true);
    try {
      const data = {
        equipmentCamera: next.camera || null,
        equipmentLighting: next.lighting || null,
        equipmentGrip: next.grip || null,
        equipmentSpecialty: next.specialty || null,
        equipmentArriving: next.arriving || null,
        equipmentReturning: next.returning || null,
        equipmentNotes: next.notes || null,
      };
      if (onPatch) {
        await onPatch(data);
        return;
      }
      await attempt("This section", () =>
        fetch(`/api/production/callsheets/${callSheetId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(data),
        }),
      );
    } finally {
      setSavingFlag(false);
    }
  }

  const fields: { key: keyof typeof form; label: string; placeholder: string; wide?: boolean }[] = [
    { key: "camera", label: "Camera Package", placeholder: "ARRI Alexa 35 + lens set, support, monitors…" },
    { key: "lighting", label: "Lighting", placeholder: "ARRI SkyPanels, HMI, Aputure, modifiers…" },
    { key: "grip", label: "Grip", placeholder: "Fisher dolly, Steadicam, grip kit…" },
    { key: "specialty", label: "Specialty", placeholder: "Drone, process trailer, MoVi, crane…" },
    { key: "arriving", label: "Rentals Arriving", placeholder: "Process trailer check-in 8:00 AM…" },
    { key: "returning", label: "Rentals Returning", placeholder: "Grip overflow returns at wrap…" },
    { key: "notes", label: "Notes", placeholder: "DIT backup plan, Frame.io C2C, client review cadence…", wide: true },
  ];

  const filled = fields.filter((f) => (form[f.key] ?? "").trim()).length;
  const statusLabel = filled === 0 ? "Empty" : filled === fields.length ? "Complete" : `${filled} of ${fields.length} filled`;
  const statusKind: SectionStatusKind = filled === 0 ? "empty" : filled === fields.length ? "complete" : "partial";

  return (
    <SectionFrame
      num="10"
      title="Equipment Notes"
      kind="new"
      status={statusLabel}
      statusKind={statusKind}
      failure={failure}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {fields.map((f) => (
          <div key={f.key} className={f.wide ? "sm:col-span-2" : ""}>
            <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] block mb-1">
              {f.label}
            </label>
            <textarea
              value={form[f.key]}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              onBlur={() => persist(form)}
              placeholder={f.placeholder}
              rows={2}
              className="w-full bg-black/60 border border-card-border text-steel text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome transition-colors leading-relaxed placeholder:text-muted/60"
            />
          </div>
        ))}
      </div>
      {savingFlag && <div className="mt-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">saving…</div>}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 11: Catering */

export function CateringSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<Meal[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ meal: "", time: "", vendor: "", notes: "" });
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The meal plan", () =>
        fetch(`/api/production/callsheets/${callSheetId}/meals`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.meal.trim()) return;
    const res = await attempt("This meal row", () =>
      fetch(`/api/production/callsheets/${callSheetId}/meals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      }),
    );
    if (!res) return;
    setForm({ meal: "", time: "", vendor: "", notes: "" });
    setAdding(false);
    load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This meal row", () =>
      fetch(`/api/production/callsheets/${callSheetId}/meals/${id}`, { method: "DELETE", credentials: "include" }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} meal${rows.length === 1 ? "" : "s"} planned` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "complete" : "empty";

  return (
    <SectionFrame
      num="11"
      title="Catering"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      actions={<SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Meal Row"}</SectionAction>}
    >
      {rows.length > 0 && (
        <div className="border border-card-border">
          <div className="grid grid-cols-[1fr_.7fr_1.3fr_1.8fr_50px] border-b border-card-border bg-black/40 px-2 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            <div className="px-2">Meal</div>
            <div className="px-2">Time</div>
            <div className="px-2">Vendor · Location</div>
            <div className="px-2">Notes</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1fr_.7fr_1.3fr_1.8fr_50px] border-b border-card-border last:border-b-0 px-2 py-2 text-xs items-center">
              <div className="px-2">
                <span className="text-[9px] uppercase tracking-[0.18em] text-chrome border border-card-border px-[7px] py-[2px] font-[family-name:var(--font-heading)]">{r.meal}</span>
              </div>
              <div className="px-2 text-chrome font-mono text-[11px]">{r.time ?? ""}</div>
              <div className="px-2 text-chrome">{r.vendor ?? ""}</div>
              <div className="px-2 text-chrome">{r.notes ?? ""}</div>
              <div className="text-right">
                <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No meals planned yet. Add a row per service and it prints on the call sheet with the time.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 border border-card-border bg-black/40 p-3">
          <FieldInput label="Meal" value={form.meal} onChange={(v) => setForm({ ...form, meal: v })} placeholder="Lunch" required />
          <FieldInput label="Time" value={form.time} onChange={(v) => setForm({ ...form, time: v })} placeholder="1:00 PM" />
          <FieldInput label="Vendor / Location" value={form.vendor} onChange={(v) => setForm({ ...form, vendor: v })} />
          <FieldInput label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
          <div className="col-span-full flex gap-2 pt-1">
            <button type="submit" className="px-3 py-1.5 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add Meal</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
          </div>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 12: Transportation */

export function TransportationSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ vehicle: "", assignment: "", driver: "", notes: "" });
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The transportation plan", () =>
        fetch(`/api/production/callsheets/${callSheetId}/vehicles`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.vehicle.trim()) return;
    const res = await attempt("This vehicle row", () =>
      fetch(`/api/production/callsheets/${callSheetId}/vehicles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      }),
    );
    if (!res) return;
    setForm({ vehicle: "", assignment: "", driver: "", notes: "" });
    setAdding(false);
    load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This vehicle row", () =>
      fetch(`/api/production/callsheets/${callSheetId}/vehicles/${id}`, { method: "DELETE", credentials: "include" }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} vehicle${rows.length === 1 ? "" : "s"}` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "complete" : "empty";

  return (
    <SectionFrame
      num="12"
      title="Transportation"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      actions={<SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Vehicle Row"}</SectionAction>}
    >
      {rows.length > 0 && (
        <div className="border border-card-border">
          <div className="grid grid-cols-[1.2fr_1.5fr_1.2fr_1.6fr_50px] border-b border-card-border bg-black/40 px-2 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            <div className="px-2">Vehicle</div>
            <div className="px-2">Assignment</div>
            <div className="px-2">Driver</div>
            <div className="px-2">Notes</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1.2fr_1.5fr_1.2fr_1.6fr_50px] border-b border-card-border last:border-b-0 px-2 py-2 text-xs items-center">
              <div className="px-2 text-steel">{r.vehicle}</div>
              <div className="px-2 text-chrome">{r.assignment ?? ""}</div>
              <div className="px-2 text-chrome">{r.driver ?? ""}</div>
              <div className="px-2 text-chrome">{r.notes ?? ""}</div>
              <div className="text-right">
                <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No vehicles assigned yet. Add a row per truck or van so crew know what is on the ground and who drives it.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 border border-card-border bg-black/40 p-3">
          <FieldInput label="Vehicle" value={form.vehicle} onChange={(v) => setForm({ ...form, vehicle: v })} placeholder="Grip Truck · 5-ton" required />
          <FieldInput label="Assignment" value={form.assignment} onChange={(v) => setForm({ ...form, assignment: v })} />
          <FieldInput label="Driver" value={form.driver} onChange={(v) => setForm({ ...form, driver: v })} />
          <FieldInput label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
          <div className="col-span-full flex gap-2 pt-1">
            <button type="submit" className="px-3 py-1.5 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add Vehicle</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
          </div>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 13: Production Notes */

export function ProductionNotesSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<ProductionNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The production notes", () =>
        fetch(`/api/production/callsheets/${callSheetId}/notes`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft.trim()) return;
    const res = await attempt("This note", () =>
      fetch(`/api/production/callsheets/${callSheetId}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ body: draft }),
      }),
    );
    if (!res) return;
    setDraft("");
    setAdding(false);
    load();
  }

  async function toggleChecked(id: string, next: boolean) {
    const res = await attempt("This checkbox", () =>
      fetch(`/api/production/callsheets/${callSheetId}/notes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ checked: next }),
      }),
    );
    if (res) load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This note", () =>
      fetch(`/api/production/callsheets/${callSheetId}/notes/${id}`, { method: "DELETE", credentials: "include" }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} item${rows.length === 1 ? "" : "s"}` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "complete" : "empty";

  return (
    <SectionFrame
      num="13"
      title="Production Notes"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      actions={<SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Add note"}</SectionAction>}
    >
      {rows.length > 0 && (
        <ul className="border border-card-border divide-y divide-card-border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-3 py-2.5 text-xs">
              <input
                type="checkbox"
                checked={r.checked}
                onChange={(e) => toggleChecked(r.id, e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-steel flex-shrink-0"
              />
              <span className={`flex-1 ${r.checked ? "text-muted line-through" : "text-chrome"}`}>{r.body}</span>
              <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No production notes yet. Add the standing rules you want read on set, one line each.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 flex gap-2 border border-card-border bg-black/40 p-3 flex-wrap">
          <input aria-label="Cell phones on silent during takes…"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Cell phones on silent during takes…"
            className="flex-1 min-w-[200px] bg-black/60 border border-card-border text-steel text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome transition-colors"
            required
          />
          <button type="submit" className="px-3 py-2 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add</button>
          <button type="button" onClick={() => setAdding(false)} className="px-3 py-2 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 14: Advance Schedule */

export function AdvanceScheduleSection({
  current,
  shootDays,
  projectId,
  // PE seam: workspace timezone threaded from the server page (TenantConfig.ianaTimezone).
  workspaceTimeZone,
}: {
  current: CallSheetSummary;
  shootDays: ShootDaySummary[];
  projectId: string;
  workspaceTimeZone: string;
}) {
  // The next SHOOT DAY, not the next call sheet. Reading the documents made
  // this block claim the shoot was over until every sheet had been built.
  const next = useMemo(() => {
    const idx = shootDays.findIndex((d) => d.callSheetId === current.id);
    if (idx < 0 || idx >= shootDays.length - 1) return null;
    return shootDays[idx + 1];
  }, [shootDays, current]);

  if (!next) {
    const onSchedule = shootDays.some((d) => d.callSheetId === current.id);
    return (
      <SectionFrame
        num="14"
        title="Advance Schedule"
        kind="new"
        status={onSchedule ? "No next day" : "Unknown"}
        statusKind="empty"
      >
        <p className="text-xs text-muted">
          {onSchedule
            ? "This is the last shoot day on the project. Nothing to advance."
            : "This call sheet is not on the project schedule, so there is no next day to show. Add its shoot day to the schedule."}
        </p>
      </SectionFrame>
    );
  }

  const nextDate = new Date(next.shootDate).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: workspaceTimeZone,
  });
  const nextHref = next.callSheetId
    ? `/app/production/projects/${projectId}/callsheets/${next.callSheetId}`
    : `/app/production/projects/${projectId}/callsheets/new?scheduleDayId=${next.scheduleDayId ?? ""}`;

  return (
    <SectionFrame
      num="14"
      title={`Advance Schedule · Day ${next.dayNumber}`}
      kind="new"
      status={next.callSheetId ? "Pulled from next day draft" : "No call sheet yet"}
      statusKind={next.callSheetId ? "auto" : "empty"}
      pullStrip={
        <PullStrip
          label="Auto-pulled from next shoot day"
          description={
            next.callSheetId
              ? "Edits live on that day's call sheet"
              : `Day ${next.dayNumber} of this shoot has no call sheet yet`
          }
          right={
            <a
              href={nextHref}
              className="text-[9px] uppercase tracking-[0.18em] text-chrome hover:text-steel border border-card-border hover:border-chrome px-2.5 py-[5px] font-semibold font-[family-name:var(--font-heading)] transition-colors"
            >
              {next.callSheetId ? `Open Day ${next.dayNumber}` : `Build Day ${next.dayNumber}`}
            </a>
          }
        />
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] block mb-1">Date</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2">{nextDate}</div>
        </div>
        <div className="sm:col-span-2">
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] block mb-1">Location</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 truncate">
            {next.locationName ?? <span className="text-muted">Not set</span>}
          </div>
        </div>
        <div>
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] block mb-1">General Call</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 font-mono">
            {formatTime(next.callTime) ?? <span className="text-muted">Not set</span>}
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] block mb-1">Status</label>
          <div className="bg-black/60 border border-card-border text-steel text-sm px-3 py-2 capitalize">
            {next.callSheetStatus ?? "No call sheet built for this day yet"}
          </div>
        </div>
      </div>
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Section 15: Emergency Contacts */

export function EmergencyContactsSection({ callSheetId }: { callSheetId: string }) {
  const [rows, setRows] = useState<EmergencyContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ label: "", info: "" });
  const { failure, attempt } = useSectionFailure();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await attempt("The emergency contacts", () =>
        fetch(`/api/production/callsheets/${callSheetId}/emergency-contacts`, { credentials: "include" }),
      );
      if (res) setRows(await res.json());
    } finally {
      setLoading(false);
    }
  }, [callSheetId, attempt]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form.label.trim() || !form.info.trim()) return;
    const res = await attempt("This contact", () =>
      fetch(`/api/production/callsheets/${callSheetId}/emergency-contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(form),
      }),
    );
    if (!res) return;
    setForm({ label: "", info: "" });
    setAdding(false);
    load();
  }

  async function handleDelete(id: string) {
    const res = await attempt("This contact", () =>
      fetch(`/api/production/callsheets/${callSheetId}/emergency-contacts/${id}`, {
        method: "DELETE",
        credentials: "include",
      }),
    );
    if (res) load();
  }

  const status = loading ? "Loading" : rows.length > 0 ? `${rows.length} on file` : failure ? "Not loaded" : "Empty";
  const statusKind: SectionStatusKind = loading ? "empty" : rows.length > 0 ? "auto" : "empty";

  return (
    <SectionFrame
      num="15"
      title="Emergency Contacts"
      kind="new"
      status={status}
      statusKind={statusKind}
      failure={failure}
      pullStrip={rows.length > 0 ? (
        <PullStrip
          label="Auto-derived"
          description="Production office + hospital + local police/fire + 911 · custom rows below"
        />
      ) : undefined}
      actions={<SectionAction onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "+ Contact Row"}</SectionAction>}
    >
      {rows.length > 0 && (
        <div className="border border-card-border">
          <div className="grid grid-cols-[1fr_2fr_50px] border-b border-card-border bg-black/40 px-2 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            <div className="px-2">Contact</div>
            <div className="px-2">Number · Info</div>
            <div />
          </div>
          {rows.map((r) => (
            <div key={r.id} className="grid grid-cols-[1fr_2fr_50px] border-b border-card-border last:border-b-0 px-2 py-2 text-xs items-center">
              <div className="px-2">
                <span className="text-[9px] uppercase tracking-[0.18em] text-chrome border border-card-border px-[7px] py-[2px] font-[family-name:var(--font-heading)]">{r.label}</span>
              </div>
              <div className="px-2 text-chrome">{r.info}</div>
              <div className="text-right">
                <button onClick={() => handleDelete(r.id)} aria-label="Remove row" className="text-[10px] text-muted hover:text-red-400 px-2 font-mono">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && !adding && !loading && (
        <p className="text-xs text-muted">No emergency contacts yet. Add the numbers crew should call first: producer, medic, nearest hospital.</p>
      )}
      {adding && (
        <form onSubmit={handleAdd} className="mt-3 grid grid-cols-3 gap-2 border border-card-border bg-black/40 p-3">
          <FieldInput label="Contact" value={form.label} onChange={(v) => setForm({ ...form, label: v })} placeholder="Producer Cell" required />
          <div className="col-span-2">
            <FieldInput label="Number · Info" value={form.info} onChange={(v) => setForm({ ...form, info: v })} placeholder="(469) 555-0142" required />
          </div>
          <div className="col-span-full flex gap-2 pt-1">
            <button type="submit" className="px-3 py-1.5 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)]">Add</button>
            <button type="button" onClick={() => setAdding(false)} className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]">Cancel</button>
          </div>
        </form>
      )}
    </SectionFrame>
  );
}

/* ────────────────────────────────────────────────────────── Run of Day · Auto-Build (helper for Section 06 actions) */

export function useRunOfDayAutoBuild(callSheetId: string) {
  const router = useRouter();
  const [building, setBuilding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleBuild() {
    setBuilding(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/production/callsheets/${callSheetId}/run-of-day`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (json.ok === false) {
        setMessage(json.message ?? "Auto-build unavailable.");
        return;
      }
      if (!res.ok) throw new ApiMessageError(typeof json?.error === "string" && json.error ? json.error : "The run of day could not be generated. Try again.");
      setMessage(`Generated ${json.created} default blocks.`);
      router.refresh();
    } catch (err) {
      setMessage(displayErrorMessage(err, "The run of day could not be generated. Try again."));
    } finally {
      setBuilding(false);
    }
  }

  return { building, message, handleBuild };
}
