"use client";

/**
 * Call Sheet Admin Editor. Matches the donor's full 15-section mockup.
 *
 * Composes:
 *   - Page head (eyebrow + h1 + Preview/Share/Save/Send actions)
 *   - Day strip (sibling call sheets as day tabs)
 *   - Sections 01-15 in the mockup order, mixing inline-rendered sections
 *     (Identity, General Crew Call, Crew List, Schedule wrapper) with
 *     imported section components from CallSheetEditorExtras
 *   - Sticky footer (status counters + Save/Send buttons)
 *
 * Per-field saves go to PATCH /api/production/callsheets/[id]. The page is
 * always-editable; there is no view/edit toggle.
 */

import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import type {
  CallSheetDetail,
  CallSheetStatus,
  CallSheetSummary,
  CrewCallEntry,
  LocationOption,
  ShootDaySummary,
} from "@/lib/production-types";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { resolveCallSheetCrew, crewIdentity } from "@/lib/call-sheet-editor-roster";
import type { CallSheetCrewRow } from "@/lib/call-sheet-key-contacts";
import { toTimeInputValue } from "@/lib/time-of-day";
import CrewSelector from "@/components/admin/production/CrewSelector";
import { useJevSearch } from "@/lib/search/use-jev-search";
import CallSheetRecipientStatus from "@/components/admin/production/CallSheetRecipientStatus";
import Breadcrumbs from "@/components/admin/production/Breadcrumbs";
import ShootDayScheduleEditor from "@/components/admin/production/ShootDayScheduleEditor";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatTime } from "@/lib/printable-helpers";

import {
  SectionFrame,
  PullStrip,
  SectionAction,
  IdentityMetaSection,
  GeneralCrewCallSection,
  KeyContactsSection,
  WeatherSection,
  HospitalSection,
  CastCallsSection,
  LocationsSection,
  EquipmentNotesSection,
  CateringSection,
  TransportationSection,
  ProductionNotesSection,
  AdvanceScheduleSection,
  EmergencyContactsSection,
  useRunOfDayAutoBuild,
} from "./CallSheetEditorExtras";

/* ───────────── Helpers */

function formatDateLong(iso: string, timeZone: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}

function formatDateShortLabel(iso: string, timeZone: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  });
}

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.round(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/* ───────────── Status pill */

function StatusBadge({
  status,
  onClick,
}: {
  status: CallSheetStatus;
  onClick?: () => void;
}) {
  const config = CALL_SHEET_STATUSES.find((s) => s.value === status);
  const color = config?.color ?? "#707070";
  const label = config?.label ?? status;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center px-3 py-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-opacity hover:opacity-80"
      style={{
        backgroundColor: `${color}20`,
        color,
        border: `1px solid ${color}40`,
      }}
      title="Click to change status"
    >
      {label}
    </button>
  );
}

/* ───────────── Day strip */

function DayStrip({
  current,
  shootDays,
  projectId,
  // PE seam: workspace timezone threaded from the server page (TenantConfig.ianaTimezone).
  workspaceTimeZone,
}: {
  current: CallSheetDetail;
  shootDays: ShootDaySummary[];
  projectId: string;
  workspaceTimeZone: string;
}) {
  // The strip lists SHOOT DAYS, not call sheets, so a day nobody has written
  // up yet still appears and links to its create form.
  const sorted = shootDays;

  if (sorted.length === 0) return null;

  return (
    // "+ Add Day" sits outside the scrolling row so it stays in view however
    // many shoot days the job has or however narrow the page is.
    <div className="flex border border-card-border bg-card">
      <div className="flex flex-1 min-w-0 overflow-x-auto">
      {sorted.map((s) => {
        const isCurrent = s.callSheetId === current.id;
        const href = s.callSheetId
          ? `/app/production/projects/${projectId}/callsheets/${s.callSheetId}`
          : `/app/production/projects/${projectId}/callsheets/new?scheduleDayId=${s.scheduleDayId ?? ""}`;
        return (
          <Link
            key={s.key}
            href={href}
            className={`px-4 sm:px-[18px] py-3 border-r last:border-r-0 border-card-border min-w-[150px] flex-1 sm:flex-none ${
              isCurrent
                ? "bg-white/[0.04] text-steel"
                : "text-muted hover:text-chrome hover:bg-white/[0.02]"
            } font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-[11px] relative no-underline`}
          >
            {isCurrent && (
              <span
                className="absolute left-0 top-0 right-0 h-[2px] bg-[#6DC3D6]"
                aria-hidden
              />
            )}
            <span className="block text-xs">
              Day {s.dayNumber} ·{" "}
              {formatDateShortLabel(s.shootDate, workspaceTimeZone)}
            </span>
            <span className="block font-mono text-[9px] text-muted normal-case tracking-normal mt-0.5">
              {s.callSheetId
                ? `${formatTime(s.callTime)} ${s.wrapTime ? `→ ${formatTime(s.wrapTime)}` : ""} · ${s.callSheetStatus ?? ""}`
                : "no call sheet yet"}
            </span>
          </Link>
        );
      })}
      </div>
      <Link
        href={`/app/production/projects/${projectId}/callsheets/new`}
        className="flex-none border-l border-card-border px-4 py-3 text-[#6DC3D6] hover:bg-[#6DC3D6]/10 font-[family-name:var(--font-heading)] uppercase tracking-[0.18em] text-[11px] no-underline flex items-center justify-center min-w-[110px]"
      >
        + Add Day
      </Link>
    </div>
  );
}

/* ───────────── Section 06: Schedule · Run of Day (wraps ShootDayScheduleEditor) */

function ScheduleSection({
  callSheetId,
  shootDaySchedule,
  projectId,
  locations,
  siblings,
  blocksCount,
  spanHours,
}: {
  callSheetId: string;
  shootDaySchedule: { id: string; scheduleDayId: string } | null;
  projectId: string;
  locations: LocationOption[];
  siblings: CallSheetSummary[];
  blocksCount: number;
  spanHours: string | null;
}) {
  const { building, message, handleBuild } = useRunOfDayAutoBuild(callSheetId);
  const status =
    blocksCount === 0
      ? "Empty"
      : spanHours
        ? `${blocksCount} event${blocksCount === 1 ? "" : "s"} · ${spanHours}`
        : `${blocksCount} event${blocksCount === 1 ? "" : "s"}`;
  const statusKind =
    blocksCount === 0 ? "empty" : blocksCount < 5 ? "partial" : "complete";

  return (
    <SectionFrame
      num="06"
      title="Schedule · Run of Day"
      kind="new"
      status={status}
      statusKind={statusKind}
      actions={
        shootDaySchedule ? (
          <SectionAction
            onClick={handleBuild}
            disabled={building}
            variant="cyan"
          >
            {building ? "Building…" : "⚡ Auto-build with Intel"}
          </SectionAction>
        ) : undefined
      }
    >
      {!shootDaySchedule ? (
        <div className="space-y-3 text-sm text-chrome">
          <p>
            On Schedule, find the shoot day and open its Day Schedule. In Attach
            Call Sheet, choose this call sheet to show its run-of-day events
            here.
          </p>
          <Link
            href={`/app/production/projects/${projectId}?tab=schedule`}
            className="inline-flex border border-card-border px-3 py-2 text-xs font-semibold text-steel hover:border-chrome"
          >
            Open project schedule
          </Link>
        </div>
      ) : (
        <>
          <ShootDayScheduleEditor
            scheduleId={shootDaySchedule.id}
            projectId={projectId}
            scheduleDayId={shootDaySchedule.scheduleDayId}
            locations={locations}
            callSheets={siblings}
          />
          {message && (
            <p className="mt-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-[#7FBE93]">
              {message}
            </p>
          )}
        </>
      )}
    </SectionFrame>
  );
}

/* ───────────── Section 08: Crew List */

interface CrewMemberOption {
  id: string;
  name: string;
  role: string;
  email: string | null;
  phone: string | null;
}

interface EquipmentEntry {
  id: string;
  itemName: string;
  category: string | null;
  quantity: number;
  dailyRate: number | null;
}

function CrewListSection({
  callSheet,
  setCallSheet,
}: {
  callSheet: CallSheetDetail;
  setCallSheet: (updater: (prev: CallSheetDetail) => CallSheetDetail) => void;
}) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [showAddCrew, setShowAddCrew] = useState(false);
  const [showCrewSelector, setShowCrewSelector] = useState(false);
  const [importingCrew, setImportingCrew] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [refreshingCrew, setRefreshingCrew] = useState(false);
  const [crewRefreshError, setCrewRefreshError] = useState<string | null>(null);
  /**
   * Four crew writes below branched on res.ok with no else. The worst was
   * saveTime: it closed the inline editor either way, so a refused call-time
   * edit snapped the old time back with no message, on the one field crew
   * actually show up on.
   */
  const [crewError, setCrewError] = useState<string | null>(null);

  const [crewOptions, setCrewOptions] = useState<CrewMemberOption[]>([]);
  const [crewOptionsError, setCrewOptionsError] = useState<string | null>(null);
  const [crewOptionsLoading, setCrewOptionsLoading] = useState(false);
  const [crewSearch, setCrewSearch] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("");
  const [newCallTime, setNewCallTime] = useState(
    toTimeInputValue(callSheet.callTime),
  );
  const [newNotes, setNewNotes] = useState("");
  const [addingCrew, setAddingCrew] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingTime, setSavingTime] = useState(false);
  const timeWritePending = useRef(false);
  const unconfirmedOverrides = useRef(new Set<string>());
  const resolvedCrew = useMemo(() => resolveCallSheetCrew({ crewCalls: callSheet.crewCalls, inheritedCrew: callSheet.inheritedCrew }), [callSheet.crewCalls, callSheet.inheritedCrew]);

  // "Empty options is fine" was wrong. This list is the crew database behind
  // the search field below, and a producer who searches an empty list reads it
  // as "nobody is in the database" and retypes people by hand, off a stale
  // phone number. The non-ok branch was silent too, so a 401 on an expired
  // session looked identical to a workspace with no crew in it.
  const loadCrew = useCallback(async () => {
    setCrewOptionsLoading(true);
    setCrewOptionsError(null);
    try {
      const res = await fetch("/api/people/crew", { credentials: "include" });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The crew database could not be loaded."),
        );
      }
      setCrewOptions(await res.json());
    } catch (err) {
      setCrewOptionsError(loadFailureMessage(err, "the crew database"));
    } finally {
      setCrewOptionsLoading(false);
    }
  }, []);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void loadCrew()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing loadCrew to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(loadCrew);
  }, [loadCrew]);

  const crewSearchResults = useJevSearch(
    crewSearch,
    crewOptions.map((crew) => ({ id: crew.id, title: crew.name, description: crew.role })),
  );
  const filteredCrew = useMemo(() => {
    const q = crewSearch.toLowerCase();
    return crewSearchResults.filter(
      crewOptions,
      (crew) => crew.id,
      (crew) =>
        !crewSearch.trim() ||
        crew.name.toLowerCase().includes(q) ||
        crew.role.toLowerCase().includes(q),
    );
  }, [crewOptions, crewSearch, crewSearchResults]);

  function withCrewContacts(
    entry: CrewCallEntry & {
      crewMember?: Pick<CrewMemberOption, "phone" | "email"> | null;
    },
    selected?: Pick<CrewMemberOption, "phone" | "email">,
  ): CrewCallEntry {
    const contact =
      entry.crewMember === undefined ? selected : entry.crewMember;
    return {
      ...entry,
      phone: entry.phone === undefined ? (contact?.phone ?? null) : entry.phone,
      email: entry.email === undefined ? (contact?.email ?? null) : entry.email,
    };
  }

  async function refreshCrew(): Promise<CrewCallEntry[] | null> {
    setRefreshingCrew(true);
    setCrewRefreshError(null);
    try {
      const res = await fetch(`/api/production/callsheets/${callSheet.id}`, {
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The crew list could not be refreshed."),
        );
      }
      const updated = await res.json();
      const crewCalls = updated.crewCalls.map((entry: CrewCallEntry) =>
        withCrewContacts(entry),
      );
      setCallSheet((prev) => ({ ...prev, crewCalls, inheritedCrew: updated.inheritedCrew ?? prev.inheritedCrew }));
      return crewCalls;
    } catch (error) {
      setCrewRefreshError(loadFailureMessage(error, "the crew list"));
      return null;
    } finally {
      setRefreshingCrew(false);
    }
  }

  async function handleImport() {
    setImportingCrew(true);
    setImportResult(null);
    try {
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/import-crew`,
        {
          method: "POST",
          credentials: "include",
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setImportResult(`Error: ${data.error || "Import failed"}`);
        return;
      }
      const summary =
        data.imported === 0
          ? (data.message ?? "All project crew already on call sheet")
          : `Imported ${data.imported} crew`;
      setImportResult(summary);
      if (!(await refreshCrew())) {
        // The import landed, so keep saying how many. Replacing the count with
        // the refresh failure alone reads as the import having failed, and the
        // producer imports again. The empty state below is suppressed for the
        // same reason: after a refused refresh the list is not known-empty, it
        // is known out of date.
        setImportResult(
          `${summary}. This page could not be refreshed, so they are not listed here yet. Reload to see them.`,
        );
      }
    } catch {
      setImportResult("Error: Import failed");
    } finally {
      setImportingCrew(false);
    }
  }

  async function handleAddCrew(e: FormEvent) {
    e.preventDefault();
    setAddingCrew(true);
    setCrewError(null);
    try {
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/crew`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            crewMemberId: pickedId || null,
            name: newName.trim(),
            role: newRole.trim(),
            callTime: newCallTime.trim(),
            notes: newNotes.trim() || null,
          }),
        },
      );
      if (!res.ok) {
        setCrewError(
          await readApiError(res, "That crew member could not be added."),
        );
      } else {
        const newCrew = withCrewContacts(
          await res.json(),
          crewOptions.find((member) => member.id === pickedId),
        );
        setCallSheet((prev) => ({
          ...prev,
          crewCalls: [...prev.crewCalls, newCrew].sort((a, b) =>
            a.callTime.localeCompare(b.callTime),
          ),
        }));
        setPickedId(null);
        setNewName("");
        setNewRole("");
        setCrewSearch("");
        setNewCallTime(toTimeInputValue(callSheet.callTime));
        setNewNotes("");
        setShowAddCrew(false);
      }
    } catch {
      setCrewError(
        "That crew addition could not be confirmed. Your entries are still here.",
      );
    } finally {
      setAddingCrew(false);
    }
  }

  async function handleCrewSelectMultiple(
    items: {
      id: string;
      name: string;
      role: string;
      dayRate: number | null;
      phone: string | null;
      email: string | null;
    }[],
  ) {
    if (items.length === 0) return false;
    setCrewError(null);
    try {
      const payload = items.map((item) => ({
        crewMemberId: item.id,
        name: item.name,
        role: item.role,
        callTime: toTimeInputValue(callSheet.callTime) || callSheet.callTime,
        notes: null,
      }));
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/crew`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        setCrewError(
          await readApiError(res, "Those crew members could not be added."),
        );
        return false;
      }
      setCrewError(null);
      const result = await res.json();
      const rows: CrewCallEntry[] = Array.isArray(result) ? result : [result];
      const newCalls = rows.map((entry) =>
        withCrewContacts(
          entry,
          items.find((item) => item.id === entry.crewMemberId),
        ),
      );
      setCallSheet((prev) => ({
        ...prev,
        crewCalls: [...prev.crewCalls, ...newCalls].sort((a, b) =>
          a.callTime.localeCompare(b.callTime),
        ),
      }));
      return true;
    } catch {
      setCrewError(
        "The crew addition could not be confirmed. Your selection is still here.",
      );
      return false;
    }
  }

  async function handleRemoveCrew(id: string, inherited: boolean) {
    if (
      !(await confirm({
        message: inherited
          ? "Remove this call-sheet override? This person will remain from the shoot day or project roster, using its call time."
          : "Remove this crew member from the call sheet?",
        destructive: true,
      }))
    )
      return;
    const res = await fetch(
      `/api/production/callsheets/${callSheet.id}/crew/${id}`,
      {
        method: "DELETE",
        credentials: "include",
      },
    );
    if (!res.ok) {
      setCrewError(
        await readApiError(res, "That crew member could not be removed."),
      );
      return;
    }
    setCrewError(null);
    setCallSheet((prev) => ({
      ...prev,
      crewCalls: prev.crewCalls.filter((c) => c.id !== id),
    }));
  }

  function startEditTime(crew: CallSheetCrewRow) {
    if (timeWritePending.current) return;
    setEditingId(crew.id);
    setEditValue(toTimeInputValue(crew.callTime));
  }

  async function saveTime(crew: CallSheetCrewRow) {
    if (timeWritePending.current) return;
    if (!editValue) {
      setCrewError("Choose a call time before saving.");
      return;
    }
    timeWritePending.current = true;
    setSavingTime(true);
    setCrewError(null);
    const key = crewIdentity(crew);
    let explicit = callSheet.crewCalls.find((row) => crewIdentity(row) === key);
    let creating = false;
    try {
      // A lost create response may have saved. Reconcile before another POST;
      // a failed read must leave both the chosen time and uncertainty intact.
      if (unconfirmedOverrides.current.has(key)) {
        const refreshed = await refreshCrew();
        if (!refreshed) return;
        explicit = refreshed.find((row) => crewIdentity(row) === key);
        if (explicit) setEditingId(`cc:${explicit.id}`);
        unconfirmedOverrides.current.delete(key);
      }
      creating = !explicit;
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/crew${explicit ? `/${explicit.id}` : ""}`,
        {
          method: explicit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(explicit ? { callTime: editValue } : {
            crewMemberId: crew.crewMemberId,
            name: crew.name,
            role: crew.role,
            callTime: editValue,
            notes: null,
          }),
        },
      );
      if (!res.ok) {
        if (creating && res.status >= 500) unconfirmedOverrides.current.add(key);
        setCrewError(await readApiError(res, "That call time could not be saved."));
        return;
      }
      const saved = withCrewContacts(await res.json(), crew);
      unconfirmedOverrides.current.delete(key);
      const explicitId = explicit?.id;
      setCallSheet((prev) => ({
        ...prev,
        crewCalls: (explicitId
          ? prev.crewCalls.map((row) => row.id === explicitId ? { ...row, callTime: saved.callTime } : row)
          : [...prev.crewCalls, saved]
        ).sort((a, b) => a.callTime.localeCompare(b.callTime)),
      }));
      setEditingId(null);
    } catch {
      if (creating) unconfirmedOverrides.current.add(key);
      setCrewError("That call time could not be confirmed. Your edit is still here. Save again to check the saved crew before retrying.");
    } finally {
      timeWritePending.current = false;
      setSavingTime(false);
    }
  }

  // Group crew by department (rough heuristic from role string)
  const departmentGroups = useMemo(() => {
    const groups: Record<string, CallSheetCrewRow[]> = {};
    for (const crew of resolvedCrew) {
      const role = (crew.role ?? "").toLowerCase();
      let dept = "Other";
      if (
        /director|producer|coordinator|production|pa\b|1st ad|2nd ad|script/.test(
          role,
        )
      )
        dept = "Production";
      else if (/dp|camera|operator|1st ac|2nd ac|dit|loader|focus/.test(role))
        dept = "Camera";
      else if (/gaffer|electric|grip|key grip|best boy/.test(role))
        dept = "Grip & Electric";
      else if (/sound|mixer|boom/.test(role)) dept = "Sound";
      else if (/art\b|prop|set dec|designer/.test(role)) dept = "Art";
      else if (/hmu|hair|makeup|wardrobe|stylist/.test(role))
        dept = "HMU & Wardrobe";
      else if (/driver|transpo|teamster/.test(role)) dept = "Transport";
      if (!groups[dept]) groups[dept] = [];
      groups[dept].push(crew);
    }
    return groups;
  }, [resolvedCrew]);

  const status =
    resolvedCrew.length === 0
      ? "Empty"
      : `${resolvedCrew.length} assigned`;
  const statusKind = resolvedCrew.length === 0 ? "empty" : "complete";

  return (
    <>
      <SectionFrame
        num="08"
        title="Crew List"
        kind="existing"
        status={status}
        statusKind={statusKind}
        pullStrip={
          resolvedCrew.length > 0 ? (
            <PullStrip
              label="Crew shown on this call sheet"
              description={`${resolvedCrew.length} on call across ${Object.keys(departmentGroups).length} department${Object.keys(departmentGroups).length === 1 ? "" : "s"}`}
              right={
                <SectionAction onClick={handleImport} disabled={importingCrew}>
                  {importingCrew ? "Importing…" : "Re-sync"}
                </SectionAction>
              }
            />
          ) : undefined
        }
        actions={
          <>
            <SectionAction onClick={handleImport} disabled={importingCrew}>
              {importingCrew ? "Importing…" : "Import Project Crew"}
            </SectionAction>
            <SectionAction onClick={() => setShowCrewSelector(true)}>
              Choose saved crew
            </SectionAction>
            <SectionAction onClick={() => setShowAddCrew(true)}>
              Add crew manually
            </SectionAction>
          </>
        }
      >
        {importResult && (
          <div
            className={`mb-3 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${importResult.startsWith("Error") ? "text-red-400" : "text-[#7FBE93]"}`}
          >
            {importResult}
          </div>
        )}

        {crewRefreshError && (
          <LoadFailureNotice
            what="the crew list"
            detail={crewRefreshError}
            retrying={refreshingCrew}
            onRetry={() => void refreshCrew()}
            compact
            className="mb-3"
          />
        )}

        {crewError && (
          <p
            role="alert"
            className="mb-3 border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
          >
            {crewError}
          </p>
        )}

        {resolvedCrew.length === 0 &&
        !showAddCrew &&
        !crewRefreshError ? (
          <p className="text-xs text-muted">
            Add crew manually or choose saved crew. Crew assigned to this shoot day or project appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-card-border border border-card-border">
            {resolvedCrew.map((crew) => {
              const inherited = (callSheet.inheritedCrew ?? []).find((row) => crewIdentity(row) === crewIdentity(crew));
              const explicitId = crew.id.startsWith("cc:") ? crew.id.slice(3) : null;
              const source = explicitId ? "Call sheet" : crew.id.startsWith("sca:") ? "Shoot day" : "Project crew";
              const sourceHref = (inherited?.id ?? crew.id).startsWith("sca:") && callSheet.scheduleDayId
                ? `/app/production/projects/${callSheet.projectId}/schedule/${callSheet.scheduleDayId}`
                : `/app/production/projects/${callSheet.projectId}/crew`;
              return (
                <div key={crew.id} className="grid min-w-0 gap-3 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="min-w-0 break-words">
                    <p className="font-medium text-steel">{crew.name}</p>
                    <p className="text-chrome">{crew.role}</p>
                    <p className="mt-1 text-xs text-muted">{source}{explicitId && inherited ? " override" : ""}</p>
                    {(inherited || !explicitId) && (
                      <Link href={sourceHref} className="mt-1 inline-flex min-h-9 items-center text-xs text-chrome underline underline-offset-4">Edit {inherited?.id.startsWith("sca:") || crew.id.startsWith("sca:") ? "shoot-day" : "project"} crew</Link>
                    )}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`crew-time-${crew.id}`} className="mb-1 block text-xs text-muted">Call time</label>
                    {editingId === crew.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          id={`crew-time-${crew.id}`}
                          aria-label={`Call time for ${crew.name}`}
                          type="time"
                          value={editValue}
                          disabled={savingTime}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") { e.preventDefault(); void saveTime(crew); }
                            if (e.key === "Escape" && !savingTime) setEditingId(null);
                          }}
                          className="min-h-11 min-w-0 max-w-full rounded border border-chrome bg-black/60 px-2 py-2 text-sm text-steel focus-visible:outline focus-visible:outline-2 focus-visible:outline-steel"
                          autoFocus
                        />
                        <button type="button" onClick={() => void saveTime(crew)} disabled={savingTime} className="min-h-11 px-2 text-sm text-steel disabled:opacity-50">{savingTime ? "Saving…" : "Save"}</button>
                        <button type="button" onClick={() => setEditingId(null)} disabled={savingTime} className="min-h-11 px-2 text-sm text-muted disabled:opacity-50">Cancel</button>
                      </div>
                    ) : (
                      <button id={`crew-time-${crew.id}`} type="button" aria-label={`Edit call time for ${crew.name}`} onClick={() => startEditTime(crew)} disabled={savingTime} className="min-h-11 text-left font-mono text-sm text-chrome underline underline-offset-4 disabled:opacity-50">{crew.callTime ? formatTime(crew.callTime) : "Set call time"}</button>
                    )}
                    {!explicitId && <p className="mt-1 text-xs leading-relaxed text-muted">Changing this time saves an override for this call sheet.</p>}
                  </div>
                  <div className="min-w-0 break-words">
                    {crew.notes && <><p className="mb-1 text-xs text-muted">Call-sheet notes</p><p className="whitespace-pre-wrap text-chrome">{crew.notes}</p></>}
                    {explicitId && (
                      <button type="button" onClick={() => void handleRemoveCrew(explicitId, !!inherited)} aria-label={`${inherited ? "Remove override for" : "Remove"} ${crew.name}`} className="mt-1 min-h-11 text-xs text-muted hover:text-red-400">{inherited ? "Remove override" : "Remove crew member"}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showAddCrew && (
          <form
            onSubmit={handleAddCrew}
            className="mt-4 border border-card-border bg-black/40 p-4 space-y-3"
          >
            <h3 className="text-[10px] uppercase tracking-[0.22em] text-steel font-[family-name:var(--font-heading)]">
              Add Crew Member
            </h3>
            <div className="relative">
              <label
                htmlFor="call-sheet-detail-client-search-crew-database"
                className="block text-[9px] uppercase tracking-[0.22em] text-muted mb-1 font-[family-name:var(--font-heading)]"
              >
                Search Crew Database
              </label>
              <input
                id="call-sheet-detail-client-search-crew-database"
                type="text"
                value={crewSearch}
                onChange={(e) => {
                  setCrewSearch(e.target.value);
                  setShowDropdown(true);
                  if (pickedId) {
                    setPickedId(null);
                    setNewName("");
                    setNewRole("");
                  }
                }}
                onFocus={() => setShowDropdown(true)}
                className="w-full bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                placeholder="Search by name or role, or leave empty for manual entry"
              />
              {crewOptionsError && (
                <LoadFailureNotice
                  what="the crew database"
                  detail={crewOptionsError}
                  retrying={crewOptionsLoading}
                  onRetry={() => void loadCrew()}
                  compact
                  className="mt-2"
                />
              )}
              {showDropdown && filteredCrew.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-[#1a1a1a] border border-card-border max-h-48 overflow-y-auto">
                  {filteredCrew.slice(0, 10).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPickedId(m.id);
                        setNewName(m.name);
                        setNewRole(m.role);
                        setCrewSearch(m.name);
                        setShowDropdown(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-white/5 flex items-center justify-between"
                    >
                      <span className="text-steel text-sm">{m.name}</span>
                      <span className="text-muted text-xs">{m.role}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="call-sheet-detail-client-name"
                  className="block text-[9px] uppercase tracking-[0.22em] text-muted mb-1 font-[family-name:var(--font-heading)]"
                >
                  Name *
                </label>
                <input
                  id="call-sheet-detail-client-name"
                  autoFocus
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                  className="w-full bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                />
              </div>
              <div>
                <label
                  htmlFor="call-sheet-detail-client-role"
                  className="block text-[9px] uppercase tracking-[0.22em] text-muted mb-1 font-[family-name:var(--font-heading)]"
                >
                  Role *
                </label>
                <input
                  id="call-sheet-detail-client-role"
                  type="text"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  required
                  placeholder="DP, Gaffer, 1st AC"
                  className="w-full bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                />
              </div>
              <div>
                <label
                  htmlFor="call-sheet-detail-client-call-time"
                  className="block text-[9px] uppercase tracking-[0.22em] text-muted mb-1 font-[family-name:var(--font-heading)]"
                >
                  Call Time *
                </label>
                <input
                  id="call-sheet-detail-client-call-time"
                  type="time"
                  value={newCallTime}
                  onChange={(e) => setNewCallTime(e.target.value)}
                  required
                  className="w-full bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                />
              </div>
              <div>
                <label
                  htmlFor="call-sheet-detail-client-notes"
                  className="block text-[9px] uppercase tracking-[0.22em] text-muted mb-1 font-[family-name:var(--font-heading)]"
                >
                  Notes
                </label>
                <input
                  id="call-sheet-detail-client-notes"
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full bg-black/60 border border-card-border text-steel text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={addingCrew}
                className="px-4 py-2 text-[10px] uppercase tracking-widest bg-steel text-black font-[family-name:var(--font-heading)] disabled:opacity-50"
              >
                {addingCrew ? "Adding…" : "Add to Call Sheet"}
              </button>
              <button
                type="button"
                onClick={() => setShowAddCrew(false)}
                className="px-4 py-2 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </SectionFrame>

      {showCrewSelector && (
        <CrewSelector
          onSelectMultiple={handleCrewSelectMultiple}
          waitForSelection
          selectionError={crewError}
          onClose={() => setShowCrewSelector(false)}
          onAddManually={() => { setShowCrewSelector(false); setShowAddCrew(true); }}
          excludeIds={resolvedCrew
            .filter((c) => c.crewMemberId)
            .map((c) => c.crewMemberId as string)}
        />
      )}
      {ConfirmDialogEl}
    </>
  );
}

/* ───────────── Sticky footer */

function StickyFooter({
  status,
  partial,
  lastSavedIso,
  onSaveDraft,
  onSend,
  onPreview,
  saving,
  sending,
  draftSaved,
  saveError,
}: {
  status: { complete: number; total: number };
  partial: number;
  lastSavedIso: string | null;
  onSaveDraft: () => void;
  onSend: () => void;
  onPreview: () => void;
  saving: boolean;
  sending: boolean;
  draftSaved: boolean;
  saveError: string | null;
}) {
  return (
    <footer className="sticky bottom-0 z-30 -mx-4 sm:-mx-6 px-4 sm:px-7 py-2 sm:py-3.5 border-t border-card-border bg-gradient-to-t from-black via-black/95 to-transparent flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 sm:gap-3">
      <div className="flex gap-4 sm:gap-5 text-[11px] text-muted flex-wrap">
        <span className="hidden sm:inline">
          <b className="text-steel font-[family-name:var(--font-heading)] font-semibold mr-1">
            {status.complete}
          </b>
          of {status.total} sections complete
        </span>
        {partial > 0 && (
          <span className="hidden sm:inline">
            <b className="text-[#E8B871] font-[family-name:var(--font-heading)] font-semibold mr-1">
              {partial}
            </b>
            partial
          </span>
        )}
        {lastSavedIso && !saving && !saveError && (
          <span>
            <b className="text-steel font-[family-name:var(--font-heading)] font-semibold mr-1">
              saved
            </b>
            {formatRelative(lastSavedIso)}
          </span>
        )}
        {saveError && (
          <p className="w-full max-w-xl text-xs leading-relaxed text-red-300">
            {saveError} Your edits are still here. Resolve the issue, then
            choose Save Draft to retry.
          </p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        <button
          type="button"
          onClick={onPreview}
          className="border border-card-border text-chrome hover:text-steel hover:border-chrome min-h-11 px-2 sm:px-3.5 py-2 text-xs sm:text-[10px] sm:uppercase sm:tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)]"
        >
          Preview
        </button>
        <button
          type="button"
          onClick={onSaveDraft}
          disabled={saving}
          className="bg-steel text-black border border-steel hover:bg-white min-h-11 px-2 sm:px-3.5 py-2 text-xs sm:text-[10px] sm:uppercase sm:tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {saving ? "Saving…" : draftSaved ? "Saved" : "Save Draft"}
        </button>
        <button
          type="button"
          onClick={onSend}
          disabled={sending}
          className="bg-[#6DC3D6] text-black border border-[#6DC3D6] hover:bg-white min-h-11 px-2 sm:px-3.5 py-2 text-xs sm:text-[10px] sm:uppercase sm:tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {sending ? "Sending…" : "Review & send"}
        </button>
      </div>
    </footer>
  );
}

/* ───────────── Main */

interface CallSheetDetailClientProps {
  callSheet: CallSheetDetail;
  scheduleDayEquipment: EquipmentEntry[] | null;
  shootDaySchedule: { id: string; scheduleDayId: string } | null;
  locations: LocationOption[];
  siblingCallSheets: CallSheetSummary[];
  /** Every shoot day on the project, built or not. See lib/call-sheet-days.ts. */
  shootDays: ShootDaySummary[];
  apiKeys?: { weather: boolean; hospital: boolean };
  // PE seam: workspace timezone (TenantConfig.ianaTimezone) formats shoot dates.
  workspaceTimeZone: string;
}

export default function CallSheetDetailClient({
  callSheet: initial,
  scheduleDayEquipment,
  shootDaySchedule,
  locations,
  siblingCallSheets,
  shootDays,
  apiKeys,
  workspaceTimeZone,
}: CallSheetDetailClientProps) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [callSheet, setCallSheet] = useState(initial);
  const [lastSaved, setLastSaved] = useState<string | null>(initial.updatedAt);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The last queued manual save includes all earlier saves on this sheet. */
  const pendingPatch = useRef<Promise<boolean> | null>(null);
  const acceptedFields = useRef<Record<string, unknown>>({ ...initial });
  const unsavedFields = useRef<
    Record<string, { value: string | null; revision: number }>
  >({});
  const patchRevision = useRef(0);
  const savingDraft = useRef(false);

  const [showSharePanel, setShowSharePanel] = useState(false);
  const [showSendPanel, setShowSendPanel] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);

  /**
   * Manual call-sheet fields share a queue and retain their latest unsaved
   * values. Collection rows and provider actions keep their separate controls.
   * Serialization prevents an older response from replacing a newer edit.
   */
  const patchCallSheet = useCallback(
    async (data: Record<string, string | null>): Promise<boolean> => {
      const changes = Object.fromEntries(
        Object.entries(data).filter(([field, value]) => {
          const accepted = acceptedFields.current[field];
          const savedValue =
            field === "shootDate" && typeof accepted === "string"
              ? accepted.split("T")[0]
              : (accepted ?? null);
          return field in unsavedFields.current || value !== savedValue;
        }),
      );
      if (Object.keys(changes).length === 0) return true;
      const revision = ++patchRevision.current;
      for (const [field, value] of Object.entries(changes)) {
        unsavedFields.current[field] = { value, revision };
      }
      const previous = pendingPatch.current;
      setSaving(true);
      setSaveError(null);
      setDraftSaved(false);
      const run = (async (): Promise<boolean> => {
        if (previous) await previous;
        try {
          const res = await fetch(
            `/api/production/callsheets/${callSheet.id}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify(changes),
            },
          );
          if (!res.ok) {
            setSaveError(
              await readApiError(
                res,
                "That edit did not save. The call sheet still holds what it held before.",
              ),
            );
            return false;
          }
          const updated = await res.json();
          acceptedFields.current = { ...acceptedFields.current, ...updated };
          for (const field of Object.keys(changes)) {
            if (unsavedFields.current[field]?.revision === revision)
              delete unsavedFields.current[field];
          }
          // Manual PATCH responses contain raw crew rows without the contact
          // details loaded by the page. Preserve the current crew collection.
          setCallSheet((prev) => ({
            ...prev,
            ...updated,
            project: prev.project,
            crewCalls: prev.crewCalls,
            inheritedCrew: prev.inheritedCrew,
          }));
          setLastSaved(new Date().toISOString());
          return true;
        } catch (err) {
          console.error("[CallSheetDetailClient] patchCallSheet", err);
          setSaveError(loadFailureMessage(err, "this call sheet"));
          return false;
        }
      })();
      pendingPatch.current = run;
      void run.finally(() => {
        if (pendingPatch.current === run) pendingPatch.current = null;
        if (!pendingPatch.current) {
          setSaving(false);
          if (Object.keys(unsavedFields.current).length > 0) {
            setSaveError(
              (current) =>
                current ||
                "Some edits have not saved. Choose Save Draft to retry.",
            );
          } else {
            setSaveError(null);
          }
        }
      });
      return run;
    },
    [callSheet.id],
  );

  /* Flush focused input, await queued manual saves, then retry retained fields
     once. Only an accepted result can produce the Saved confirmation. */
  const handleSaveDraft = useCallback(async () => {
    if (savingDraft.current) return;
    savingDraft.current = true;
    setDraftSaved(false);
    try {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      const pending = pendingPatch.current;
      if (pending && !(await pending)) return;
      while (pendingPatch.current) {
        if (!(await pendingPatch.current)) return;
      }
      const retry = Object.fromEntries(
        Object.entries(unsavedFields.current).map(([field, edit]) => [
          field,
          edit.value,
        ]),
      );
      if (Object.keys(retry).length > 0 && !(await patchCallSheet(retry)))
        return;
      while (pendingPatch.current) {
        if (!(await pendingPatch.current)) return;
      }
      if (Object.keys(unsavedFields.current).length > 0) return;
      setSaveError(null);
      setDraftSaved(true);
      window.setTimeout(() => setDraftSaved(false), 2000);
    } finally {
      savingDraft.current = false;
    }
  }, [patchCallSheet]);

  const patchShootDate = useCallback(
    async (iso: string) => {
      await patchCallSheet({ shootDate: iso });
    },
    [patchCallSheet],
  );

  /* Status counters for sticky footer */
  const sectionStatus = useMemo(() => {
    let complete = 0;
    let partial = 0;
    const total = 15;
    // 01 Identity: complete if project + shoot date (always true given we have both)
    complete++;
    // 02 General Crew Call: complete if callTime set
    if (callSheet.callTime) complete++;
    // 03 Key Contacts: handled async; treat as complete if email/phone count > 0 in crew
    if (resolveCallSheetCrew(callSheet).length > 0) complete++;
    // 04 Weather: count filled periods
    {
      const filled = [
        callSheet.weatherMorningSummary,
        callSheet.weatherSummary,
        callSheet.weatherEveningSummary,
      ].filter(Boolean).length;
      if (filled === 3) complete++;
      else if (filled > 0) partial++;
    }
    // 05 Hospital
    if (callSheet.hospitalName || callSheet.hospitalAddress) complete++;
    // 06 Schedule
    if ((callSheet.scheduleBlocks?.length ?? 0) > 0) complete++;
    else if (shootDaySchedule) partial++;
    // 07 Cast: async; can't easily detect. Assume partial if project has cast (no signal here).
    // For now: skip the credit.
    // 08 Crew List
    if (resolveCallSheetCrew(callSheet).length > 0) complete++;
    // 09 Locations
    if (callSheet.locationId || callSheet.locationName) complete++;
    // 10 Equipment Notes
    {
      const filled = [
        callSheet.equipmentCamera,
        callSheet.equipmentLighting,
        callSheet.equipmentGrip,
        callSheet.equipmentSpecialty,
        callSheet.equipmentArriving,
        callSheet.equipmentReturning,
        callSheet.equipmentNotes,
      ].filter(Boolean).length;
      if (filled === 7) complete++;
      else if (filled > 0) partial++;
    }
    // 11-13, 15: async (catering, transport, notes, emergency). Skip credit; sticky footer just shows what's known.
    // 14 Advance: complete if a next sibling exists
    {
      const idx = shootDays.findIndex((s) => s.callSheetId === callSheet.id);
      if (idx >= 0 && idx < shootDays.length - 1) complete++;
    }
    return { complete, total, partial };
  }, [callSheet, shootDays, shootDaySchedule]);

  /* Day indicator: "Day N of M" */
  // dayIndicator counts ScheduleDay rows on the server. When it is null the
  // shoot span is genuinely unknown, so the editor says so instead of falling
  // back to "1 of 1" on a three-day job.
  const dayLabel = useMemo(() => {
    if (callSheet.dayIndicator) {
      return `${callSheet.dayIndicator.day} of ${callSheet.dayIndicator.total}`;
    }
    return "Not on the project schedule";
  }, [callSheet.dayIndicator]);

  const dayNumber = useMemo(
    () => callSheet.dayIndicator?.day ?? null,
    [callSheet.dayIndicator],
  );

  /* Schedule block span for Section 06 status */
  const scheduleSpan = useMemo(() => {
    const blocks = callSheet.scheduleBlocks ?? [];
    if (blocks.length === 0)
      return { count: 0, spanHours: null as string | null };
    const first = blocks[0].startTime;
    const last = blocks[blocks.length - 1].endTime;
    if (!first || !last) return { count: blocks.length, spanHours: null };
    const [fh, fm] = first.split(":").map(Number);
    const [lh, lm] = last.split(":").map(Number);
    if (isNaN(fh) || isNaN(lh))
      return { count: blocks.length, spanHours: null };
    const totalMin = lh * 60 + lm - (fh * 60 + fm);
    if (totalMin <= 0) return { count: blocks.length, spanHours: null };
    const hrs = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return {
      count: blocks.length,
      spanHours: mins === 0 ? `${hrs}h day` : `${hrs}h ${mins}m day`,
    };
  }, [callSheet.scheduleBlocks]);

  /* Status badge cycle */
  const cycleStatus = useCallback(async () => {
    const statusOrder: CallSheetStatus[] = ["draft", "sent", "confirmed"];
    const currentIdx = statusOrder.indexOf(callSheet.status);
    const nextStatus = statusOrder[(currentIdx + 1) % statusOrder.length];
    setSaveError(null);
    try {
      const res = await fetch(`/api/production/callsheets/${callSheet.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        setSaveError(
          await readApiError(
            res,
            `The status was not changed to ${nextStatus}. This call sheet is still ${callSheet.status}.`,
          ),
        );
        return;
      }
      const updated = await res.json();
      setCallSheet((prev) => ({ ...prev, status: updated.status }));
    } catch (err) {
      console.error("[CallSheetDetailClient] cycleStatus", err);
      setSaveError(loadFailureMessage(err, "the call sheet status"));
    }
  }, [callSheet.id, callSheet.status]);

  /* Send to Crew */
  const crewWithEmail = callSheet.crewCalls.filter((c) => c.email);

  async function handleSendToCrew() {
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch(
        `/api/production/callsheets/${callSheet.id}/send`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ confirm: true }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setSendResult(`Error: ${data.error || "Send failed"}`);
        return;
      }
      setSendResult(
        `Sent to ${data.sent} crew member${data.sent !== 1 ? "s" : ""}${data.skipped > 0 ? ` (${data.skipped} skipped, no email)` : ""}`,
      );
      setCallSheet((prev) => ({
        ...prev,
        lastSentAt: new Date().toISOString(),
        sentCount: (prev.sentCount ?? 0) + (data.sent ?? 0),
      }));
    } catch {
      setSendResult("Error: Send failed");
    } finally {
      setSending(false);
    }
  }

  /* Delete */
  async function handleDelete() {
    if (
      !(await confirm({
        message:
          "Delete this call sheet? This will also remove all crew calls. This cannot be undone.",
        destructive: true,
      }))
    )
      return;
    const res = await fetch(`/api/production/callsheets/${callSheet.id}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!res.ok) {
      // The dialog said this cannot be undone and the producer agreed to it.
      // Answering that with nothing at all is the one outcome they cannot read.
      setDeleteError(
        await readApiError(res, "This call sheet could not be deleted."),
      );
      return;
    }
    router.push(
      `/app/production/projects/${callSheet.projectId}?tab=callsheets`,
    );
    router.refresh();
  }

  const projectMeta = [callSheet.project.clientName, callSheet.project.agency]
    .filter(Boolean)
    .join(" · ");

  /* Current call sheet projected as a CallSheetSummary for advance-section lookup */
  const currentSummary: CallSheetSummary = useMemo(
    () => ({
      id: callSheet.id,
      projectId: callSheet.projectId,
      shootDate: callSheet.shootDate,
      callTime: callSheet.callTime,
      wrapTime: callSheet.wrapTime,
      locationId: callSheet.locationId,
      locationName: callSheet.locationName,
      status: callSheet.status,
    }),
    [callSheet],
  );

  return (
    <AdminPaperPage width="wide">
      <div className="pt-4 sm:pt-6 space-y-4 pb-[120px]">
        <Breadcrumbs
          items={[
            {
              label: callSheet.project.title,
              href: `/app/production/projects/${callSheet.project.id}`,
            },
            {
              label: "Call Sheets",
              href: `/app/production/projects/${callSheet.project.id}?tab=callsheets`,
            },
            {
              label: formatDateShortLabel(
                callSheet.shootDate,
                workspaceTimeZone,
              ),
            },
          ]}
        />

        {/* Page head */}
        <div className="flex justify-between items-start gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="font-[family-name:var(--font-heading)] uppercase tracking-[0.25em] text-[10px] text-muted mb-1.5">
              Logistics · Call Sheets
            </div>
            <h1 className="font-[family-name:var(--font-heading)] uppercase tracking-[0.1em] text-2xl sm:text-[26px] text-steel font-bold leading-tight m-0">
              {dayNumber === null
                ? "Call Sheet"
                : `Call Sheet · Day ${dayNumber}`}
            </h1>
            <div className="text-muted text-xs sm:text-sm mt-1 flex items-center gap-2 flex-wrap">
              <span>
                {formatDateLong(callSheet.shootDate, workspaceTimeZone)}
              </span>
              <span className="text-muted">·</span>
              <span>
                {dayNumber === null
                  ? "Day not on the project schedule"
                  : `editing Day ${dayLabel}`}
              </span>
              {lastSaved && !saving && !saveError && (
                <>
                  <span className="text-muted">·</span>
                  <span>last saved {formatRelative(lastSaved)}</span>
                </>
              )}
              <StatusBadge status={callSheet.status} onClick={cycleStatus} />
            </div>
          </div>
          <div className="flex gap-2 flex-wrap justify-end">
            <a
              href={`/app/production/callsheets/${callSheet.id}/preview`}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-card-border text-chrome hover:text-steel hover:border-chrome px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)] inline-flex items-center gap-2"
            >
              Preview Output
            </a>
            <button
              type="button"
              onClick={() => setShowSharePanel(true)}
              className="border border-card-border text-chrome hover:text-steel hover:border-chrome px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)]"
            >
              Share Link
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSendPanel((v) => !v);
                setSendResult(null);
              }}
              className="bg-[#6DC3D6] text-black border border-[#6DC3D6] hover:bg-white px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)]"
            >
              Send to Crew
            </button>
            <Link
              href={`/app/production/projects/${callSheet.project.id}/shoot/dprs/new?callSheetId=${callSheet.id}`}
              className="border border-card-border text-chrome hover:text-steel hover:border-chrome px-3.5 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)] inline-flex items-center gap-2"
            >
              Start Shoot Day
            </Link>
            <button
              type="button"
              onClick={handleDelete}
              className="text-red-400 hover:text-red-300 px-3 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold font-[family-name:var(--font-heading)]"
            >
              Delete
            </button>
          </div>
        </div>

        {/* Project meta sub-line */}
        {projectMeta && (
          <div className="text-muted text-xs font-mono -mt-2">
            {projectMeta}
          </div>
        )}

        {/* A refused save. This sits directly under the "last saved" stamp on
            purpose: that stamp is still showing the last save that DID land,
            and this is the sentence that stops it from being read as this one. */}
        {saveError && (
          <div
            role="alert"
            className="border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
          >
            {saveError}
          </div>
        )}

        {/* Send to Crew quick panel */}
        {showSendPanel && (
          <div className="border border-card-border bg-black/40 p-4 space-y-3">
            <p className="text-[10px] uppercase tracking-[0.22em] text-steel font-[family-name:var(--font-heading)]">
              Send Call Sheet to Crew
            </p>
            {crewWithEmail.length === 0 ? (
              <p className="text-muted text-sm">
                No crew members have email addresses on file.
              </p>
            ) : (
              <>
                <ul className="space-y-1">
                  {crewWithEmail.map((c) => (
                    <li key={c.id} className="text-sm text-chrome flex gap-3">
                      <span className="text-steel">{c.name}</span>
                      <span className="text-muted">{c.email}</span>
                    </li>
                  ))}
                </ul>
                {callSheet.crewCalls.length > crewWithEmail.length && (
                  <p className="text-muted text-xs">
                    {callSheet.crewCalls.length - crewWithEmail.length} without
                    email will be skipped.
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSendToCrew}
                    disabled={sending}
                    className="bg-steel text-black px-4 py-2 text-[10px] uppercase tracking-widest font-semibold font-[family-name:var(--font-heading)] disabled:opacity-50"
                  >
                    {sending
                      ? "Sending…"
                      : `Send to ${crewWithEmail.length} Crew`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSendPanel(false);
                      setSendResult(null);
                    }}
                    className="text-muted hover:text-white px-3 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
            {deleteError && (
              <p
                role="alert"
                className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-400"
              >
                {deleteError}
              </p>
            )}
            {sendResult && (
              <p
                className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${sendResult.startsWith("Error") ? "text-red-400" : "text-[#7FBE93]"}`}
              >
                {sendResult}
              </p>
            )}
          </div>
        )}

        {/* Distribution status: who has viewed / confirmed / bounced. Renders
            only after a send (returns null with no recipients). */}
        <CallSheetRecipientStatus callSheetId={callSheet.id} />

        {/* Day strip */}
        <DayStrip
          current={callSheet}
          shootDays={shootDays}
          projectId={callSheet.project.id}
          workspaceTimeZone={workspaceTimeZone}
        />

        <nav aria-label="Call sheet preparation" className="flex flex-wrap gap-x-4 gap-y-1 border-y border-card-border py-2">
          {[
            ["01", "Date & project"],
            ["02", "Call times"],
            ["08", "Crew"],
            ["09", "Locations"],
            ["06", "Schedule"],
            ["03", "Key contacts"],
          ].map(([number, label]) => (
            <a key={number} href={`#call-sheet-section-${number}`} className="inline-flex min-h-11 items-center text-sm text-chrome underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">{label}</a>
          ))}
        </nav>

        {/* ─── Sections ─── */}

        {/* 01 */}
        <IdentityMetaSection
          callSheet={callSheet}
          onPatchShootDate={patchShootDate}
          dayLabel={dayLabel}
        />

        {/* 02 */}
        <GeneralCrewCallSection
          callSheet={callSheet}
          scheduleBlocks={callSheet.scheduleBlocks}
          onPatch={patchCallSheet}
        />

        {/* 03 */}
        <KeyContactsSection callSheetId={callSheet.id} />

        {/* 04 */}
        <WeatherSection
          callSheetId={callSheet.id}
          onPatch={patchCallSheet}
          initial={{
            morningSummary: callSheet.weatherMorningSummary,
            morningTemp: callSheet.weatherMorningTemp,
            middaySummary: callSheet.weatherSummary,
            middayTemp: callSheet.weatherTemp,
            eveningSummary: callSheet.weatherEveningSummary,
            eveningTemp: callSheet.weatherEveningTemp,
            fetchedAt: callSheet.weatherFetchedAt,
          }}
          showRefresh={!!apiKeys?.weather}
        />

        {/* 05 */}
        <HospitalSection
          callSheetId={callSheet.id}
          onPatch={patchCallSheet}
          initial={{
            name: callSheet.hospitalName,
            address: callSheet.hospitalAddress,
            phone: callSheet.hospitalPhone,
            distance: callSheet.hospitalDistance,
          }}
          showLookup={!!apiKeys?.hospital}
        />

        {/* 06 */}
        <ScheduleSection
          callSheetId={callSheet.id}
          shootDaySchedule={shootDaySchedule}
          projectId={callSheet.project.id}
          locations={locations}
          siblings={siblingCallSheets}
          blocksCount={scheduleSpan.count}
          spanHours={scheduleSpan.spanHours}
        />

        {/* 07 */}
        <CastCallsSection callSheetId={callSheet.id} />

        {/* 08 */}
        <CrewListSection callSheet={callSheet} setCallSheet={setCallSheet} />

        {/* 09 */}
        <LocationsSection
          primaryLocationId={callSheet.locationId}
          primaryLocationName={callSheet.locationName}
          primaryLocationAddress={callSheet.locationAddress}
          parkingNotes={callSheet.parkingNotes}
          projectId={callSheet.project.id}
          projectLocations={locations}
          onPatch={patchCallSheet}
        />

        {/* 10 */}
        <EquipmentNotesSection
          callSheetId={callSheet.id}
          onPatch={patchCallSheet}
          initial={{
            camera: callSheet.equipmentCamera,
            lighting: callSheet.equipmentLighting,
            grip: callSheet.equipmentGrip,
            specialty: callSheet.equipmentSpecialty,
            arriving: callSheet.equipmentArriving,
            returning: callSheet.equipmentReturning,
            notes: callSheet.equipmentNotes,
          }}
        />

        {/* 11 */}
        <CateringSection callSheetId={callSheet.id} />

        {/* 12 */}
        <TransportationSection callSheetId={callSheet.id} />

        {/* 13 */}
        <ProductionNotesSection callSheetId={callSheet.id} />

        {/* 14 */}
        <AdvanceScheduleSection
          current={currentSummary}
          shootDays={shootDays}
          projectId={callSheet.project.id}
          workspaceTimeZone={workspaceTimeZone}
        />

        {/* 15 */}
        <EmergencyContactsSection callSheetId={callSheet.id} />

        {/* Scheduled equipment readout, kept for parity with existing surface */}
        {scheduleDayEquipment && scheduleDayEquipment.length > 0 && (
          <SectionFrame
            num="10·"
            title="Equipment planning"
            kind="existing"
            status={`${scheduleDayEquipment.length} from schedule day`}
            statusKind="complete"
          >
            <p className="mb-3 text-sm leading-relaxed text-muted">Internal planning only. Add crew-facing equipment instructions in <a href="#call-sheet-section-10" className="text-chrome underline underline-offset-4">Equipment Notes</a>.</p>
            <div className="border border-card-border overflow-x-auto">
              <div className="grid grid-cols-[2fr_1fr_60px_1fr] border-b border-card-border bg-black/40 px-3 py-2 text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
                <div>Item</div>
                <div>Category</div>
                <div className="text-right">Qty</div>
                <div className="text-right">Daily</div>
              </div>
              {scheduleDayEquipment.map((eq) => (
                <div
                  key={eq.id}
                  className="grid grid-cols-[2fr_1fr_60px_1fr] border-b border-card-border last:border-b-0 px-3 py-2 text-xs items-center"
                >
                  <div className="text-steel">{eq.itemName}</div>
                  <div className="text-chrome">{eq.category ?? ""}</div>
                  <div className="text-chrome text-right font-mono">
                    {eq.quantity}
                  </div>
                  <div className="text-chrome text-right font-mono">
                    {eq.dailyRate != null ? `$${eq.dailyRate}/day` : ""}
                  </div>
                </div>
              ))}
            </div>
          </SectionFrame>
        )}
      </div>

      <StickyFooter
        status={{
          complete: sectionStatus.complete,
          total: sectionStatus.total,
        }}
        partial={sectionStatus.partial}
        lastSavedIso={lastSaved}
        onPreview={() =>
          window.open(
            `/app/production/callsheets/${callSheet.id}/preview`,
            "_blank",
            "noopener,noreferrer",
          )
        }
        onSaveDraft={handleSaveDraft}
        onSend={() => {
          setShowSendPanel(true);
          setSendResult(null);
        }}
        saving={saving}
        sending={sending}
        draftSaved={draftSaved}
        saveError={saveError}
      />

      {ConfirmDialogEl}
      {showSharePanel && (
        <ShareDocPanel
          apiPath={`/api/production/callsheets/${callSheet.id}/share`}
          docLabel="Call Sheet"
          onClose={() => setShowSharePanel(false)}
        />
      )}
    </AdminPaperPage>
  );
}
