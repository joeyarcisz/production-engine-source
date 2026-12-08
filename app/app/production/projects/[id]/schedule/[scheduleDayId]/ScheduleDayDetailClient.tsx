"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { EmptyState } from "@/components/app/EmptyState";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import EquipmentSelector, { type EquipmentItem } from "@/components/admin/production/EquipmentSelector";
import CrewSelector from "@/components/admin/production/CrewSelector";
import LocationSelector from "@/components/admin/production/LocationSelector";
import PrintableScheduleDay from "@/components/admin/production/PrintableScheduleDay";
import Breadcrumbs from "@/components/admin/production/Breadcrumbs";
import type { ScheduleCrewEntry, ScheduleEquipmentEntry } from "@/lib/production-types";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";
import { toTimeInputValue } from "@/lib/time-of-day";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatTime } from "@/lib/printable-helpers";

interface ScheduleDayData {
  id: string;
  projectId: string;
  date: string;
  startTime: string;
  wrapTime: string | null;
  locationId: string | null;
  locationName: string | null;
  locationAddress: string | null;
  notes: string | null;
  project: { id: string; title: string };
  callSheet: { id: string; status: string } | null;
  shotLists: { id: string; title: string }[];
  crewAssignments: ScheduleCrewEntry[];
  equipmentAssignments: ScheduleEquipmentEntry[];
  createdAt: string;
  updatedAt: string;
}

interface ProjectCrewEntry {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  dayRate: number | null;
  crewMember: { id: string; name: string; role: string; dayRate: number | null } | null;
}

interface Props {
  scheduleDay: ScheduleDayData;
  inventory: EquipmentItem[];
  categories: string[];
  projectCrew: ProjectCrewEntry[];
  /**
   * The workspace's wall-clock zone, resolved by the server page. A client
   * component cannot read the tenant scope, so the day a producer sees here
   * (and prints for crew) has to be handed down rather than assumed.
   */
  timeZone: string;
}

function formatDateLong(dateStr: string, timeZone: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone,
  });
}

const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
const labelClasses =
  "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

export default function ScheduleDayDetailClient({
  scheduleDay: initial,
  inventory,
  categories,
  projectCrew,
  timeZone,
}: Props) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [day, setDay] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [showCrewSelector, setShowCrewSelector] = useState(false);
  const [showEquipmentSelector, setShowEquipmentSelector] = useState(false);
  const [showManualCrew, setShowManualCrew] = useState(false);
  const [showManualEquipment, setShowManualEquipment] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Edit form state
  const [editDate, setEditDate] = useState(day.date.split("T")[0]);
  const [editStartTime, setEditStartTime] = useState(toTimeInputValue(day.startTime));
  const [editWrapTime, setEditWrapTime] = useState(toTimeInputValue(day.wrapTime));
  const [editLocationId, setEditLocationId] = useState<string | null>(day.locationId ?? null);
  const [editLocationName, setEditLocationName] = useState(day.locationName ?? "");
  const [editLocationAddress, setEditLocationAddress] = useState(day.locationAddress ?? "");
  const [editNotes, setEditNotes] = useState(day.notes ?? "");

  // Manual crew form state
  const [manualCrewName, setManualCrewName] = useState("");
  const [manualCrewRole, setManualCrewRole] = useState("");
  const [manualCrewCallTime, setManualCrewCallTime] = useState("");
  const [manualCrewRate, setManualCrewRate] = useState("");
  const [manualCrewNotes, setManualCrewNotes] = useState("");

  // Manual equipment form state
  const [manualEqName, setManualEqName] = useState("");
  const [manualEqCategory, setManualEqCategory] = useState("");
  const [manualEqQuantity, setManualEqQuantity] = useState("1");
  const [manualEqRate, setManualEqRate] = useState("");
  const [manualEqNotes, setManualEqNotes] = useState("");

  const manualCrewNameRef = useRef<HTMLInputElement>(null);
  const manualEquipmentNameRef = useRef<HTMLInputElement>(null);

  function openManualCrew() {
    setShowManualCrew(true);
  }

  function openManualEquipment() {
    setShowManualEquipment(true);
  }

  // Run after the selector's focus-restoration cleanup, including when a
  // producer returns to an already-open manual form. Keep their draft values.
  useEffect(() => {
    if (showManualCrew && !showCrewSelector) manualCrewNameRef.current?.focus();
  }, [showManualCrew, showCrewSelector]);
  useEffect(() => {
    if (showManualEquipment && !showEquipmentSelector) manualEquipmentNameRef.current?.focus();
  }, [showManualEquipment, showEquipmentSelector]);

  // ── Refresh data ──
  // Every write on this page ends here, so a failed refresh left the crew and
  // equipment tables showing the state from BEFORE the write with nothing
  // saying so: an added crew member simply never appeared, and a producer who
  // added them again got a duplicate. The non-ok branch was silent too, so a
  // 500 fell straight through `if (res.ok)`. The stale tables are still the
  // last true answer, so they stay on screen and the notice says they are old.
  const refreshDay = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/production/schedule/${day.id}`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The latest shoot day details could not be loaded."),
        );
      }
      setDay(await res.json());
      setRefreshError(null);
    } catch (err) {
      setRefreshError(loadFailureMessage(err, "the latest shoot day details"));
    } finally {
      setRefreshing(false);
    }
  }, [day.id]);

  // ── Edit day details ──
  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch(`/api/production/schedule/${day.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: editDate,
          startTime: editStartTime.trim(),
          wrapTime: editWrapTime.trim() || null,
          locationId: editLocationId || null,
          locationName: editLocationName.trim() || null,
          locationAddress: editLocationAddress.trim() || null,
          notes: editNotes.trim() || null,
        }),
      });

      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The shoot day could not be updated. Try again."));
      }

      const updated = await res.json();
      setDay(updated);
      setEditing(false);
    } catch (err) {
      setError(displayErrorMessage(err, "The shoot day could not be updated. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  // ── Delete day ──
  async function handleDelete() {
    if (!await confirm({ message: "Delete this shoot day? This cannot be undone.", destructive: true })) return;
    setSubmitting(true);

    try {
      const res = await fetch(`/api/production/schedule/${day.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The shoot day could not be deleted. Try again."));
      router.push(`/app/production/projects/${day.projectId}?tab=schedule`);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The shoot day could not be deleted. Try again."));
      setSubmitting(false);
    }
  }

  // ── Add crew from selector (multi-select) ──
  async function handleCrewSelectMultiple(items: {
    id: string;
    name: string;
    role: string;
    dayRate: number | null;
  }[]) {
    if (items.length === 0) return;
    try {
      const payload = items.map((crew) => ({
        crewMemberId: crew.id,
        name: crew.name,
        role: crew.role,
        rate: crew.dayRate,
        callTime: day.startTime,
      }));
      const res = await fetch(`/api/production/schedule/${day.id}/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add that crew to this day. Try again."),
        );
      }
      await refreshDay();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not add that crew to this day. Try again."),
      );
    }
  }

  // ── Apply all project crew to this day ──
  async function handleApplyProjectCrew() {
    const assignedIds = new Set(
      day.crewAssignments
        .filter((a) => a.crewMemberId)
        .map((a) => a.crewMemberId as string)
    );
    const toAdd = projectCrew.filter(
      (pc) => pc.crewMemberId && !assignedIds.has(pc.crewMemberId)
    );
    if (toAdd.length === 0) return;

    try {
      const payload = toAdd.map((pc) => ({
        crewMemberId: pc.crewMemberId,
        name: pc.name,
        role: pc.role,
        rate: pc.dayRate,
        callTime: day.startTime,
      }));
      const res = await fetch(`/api/production/schedule/${day.id}/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not apply the project crew to this day. Try again."),
        );
      }
      await refreshDay();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not apply the project crew to this day. Try again."),
      );
    }
  }

  // ── Add manual crew ──
  async function handleManualCrewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualCrewName.trim() || !manualCrewRole.trim()) return;

    try {
      const res = await fetch(`/api/production/schedule/${day.id}/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: manualCrewName.trim(),
          role: manualCrewRole.trim(),
          callTime: manualCrewCallTime.trim() || null,
          rate: parseMoney(manualCrewRate),
          notes: manualCrewNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add that crew member. Try again."),
        );
      }
      setManualCrewName("");
      setManualCrewRole("");
      setManualCrewCallTime("");
      setManualCrewRate("");
      setManualCrewNotes("");
      setShowManualCrew(false);
      await refreshDay();
    } catch (err) {
      // The form keeps what was typed, so the retry does not start over.
      toast.error(
        displayErrorMessage(err, "Could not add that crew member. Try again."),
      );
    }
  }

  // ── Remove crew ──
  async function removeCrew(assignmentId: string) {
    try {
      const res = await fetch(
        `/api/production/schedule/${day.id}/crew/${assignmentId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not remove that crew member. Try again."),
        );
      }
      await refreshDay();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove that crew member. Try again."),
      );
    }
  }

  // ── Add equipment from selector (multi-select) ──
  async function handleEquipmentSelectMultiple(items: {
    id: string;
    name: string;
    category: string;
    dailyRate: number;
    quantity: number;
  }[]) {
    if (items.length === 0) return;
    try {
      // One POST per item, and a non-ok response does not reject, so this used
      // to swallow every rejected item: the day refreshed, the item was absent,
      // and nothing said which of them failed. Each response is checked, and a
      // partial failure names the count rather than reporting a clean add.
      const responses = await Promise.all(
        items.map((item) =>
          fetch(`/api/production/schedule/${day.id}/equipment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              itemName: item.name,
              category: item.category,
              quantity: item.quantity,
              // The route reads a dollar `dailyRate` and converts it to cents
              // itself; sending cents under another name left every rate null.
              dailyRate: item.dailyRate,
            }),
          })
        )
      );
      const failed = responses.filter((res) => !res.ok);
      if (failed.length > 0) {
        const detail = await readApiError(
          failed[0],
          "Could not add that equipment to this day. Try again.",
        );
        // Show whatever did save before reporting what did not.
        await refreshDay();
        toast.error(
          failed.length === responses.length
            ? detail
            : `${failed.length} of ${responses.length} items were not added. The equipment list shows what saved.`,
        );
        return;
      }
      await refreshDay();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not add that equipment to this day. Try again."),
      );
    }
  }

  // ── Add manual equipment ──
  async function handleManualEquipmentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualEqName.trim()) return;

    try {
      const res = await fetch(`/api/production/schedule/${day.id}/equipment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: manualEqName.trim(),
          category: manualEqCategory.trim() || null,
          quantity: manualEqQuantity ? Number(manualEqQuantity) : 1,
          dailyRate: parseMoney(manualEqRate),
          notes: manualEqNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add that equipment. Try again."),
        );
      }
      setManualEqName("");
      setManualEqCategory("");
      setManualEqQuantity("1");
      setManualEqRate("");
      setManualEqNotes("");
      setShowManualEquipment(false);
      await refreshDay();
    } catch (err) {
      // The form keeps what was typed, so the retry does not start over.
      toast.error(
        displayErrorMessage(err, "Could not add that equipment. Try again."),
      );
    }
  }

  // ── Remove equipment ──
  async function removeEquipment(assignmentId: string) {
    try {
      const res = await fetch(
        `/api/production/schedule/${day.id}/equipment/${assignmentId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not remove that equipment. Try again."),
        );
      }
      await refreshDay();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove that equipment. Try again."),
      );
    }
  }

  // ── Print ──
  function handlePrint() {
    window.print();
  }

  // Totals. The schedule list view reuses these via plannedDayCost() in
  // lib/schedule-day-cost.ts (identical formula: crew sum + equipment sum).
  const totalCrewRate = day.crewAssignments.reduce(
    (sum, c) => sum + (c.rate ?? 0),
    0
  );
  const totalEquipmentCost = day.equipmentAssignments.reduce(
    (sum, eq) => sum + (eq.dailyRate ?? 0) * eq.quantity,
    0
  );

  return (
    <>
      <AdminPaperPage width="wide" className="print:hidden">
        {/* Breadcrumbs */}
        <Breadcrumbs items={[
          { label: day.project.title, href: `/app/production/projects/${day.project.id}` },
          { label: "Schedule", href: `/app/production/projects/${day.projectId}?tab=schedule` },
          { label: new Date(day.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }) },
        ]} />

        {/* Back + Actions */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <Link
            href={`/app/production/projects/${day.projectId}?tab=schedule`}
            className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
          >
            &larr; Schedule
          </Link>
          <div className="flex items-center gap-3">
            <button
              onClick={handlePrint}
              className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-card-border rounded"
            >
              Print
            </button>
            <button
              onClick={() => {
                if (!editing) {
                  // Re-sync edit state from current day data
                  setEditDate(day.date.split("T")[0]);
                  setEditStartTime(toTimeInputValue(day.startTime));
                  setEditWrapTime(toTimeInputValue(day.wrapTime));
                  setEditLocationId(day.locationId ?? null);
                  setEditLocationName(day.locationName ?? "");
                  setEditLocationAddress(day.locationAddress ?? "");
                  setEditNotes(day.notes ?? "");
                }
                setEditing(!editing);
              }}
              className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-card-border rounded text-muted hover:text-white"
            >
              {editing ? "Cancel Edit" : "Edit Details"}
            </button>
            <button
              onClick={handleDelete}
              disabled={submitting}
              className="text-red-400 hover:text-red-300 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
            >
              Delete
            </button>
          </div>
        </div>

        {/* A refresh that failed after a write. The tables below still hold the
            last answer the server gave, so they stay; this says they are old. */}
        {refreshError && (
          <LoadFailureNotice
            what="the latest shoot day details"
            detail={refreshError}
            retrying={refreshing}
            onRetry={() => void refreshDay()}
          />
        )}

        {/* Header Card */}
        <div className="dashboard-card">
          <div className="dashboard-card-header">
            <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Shoot Day Details
            </h1>
          </div>

          <div className="dashboard-card-body">
            {editing ? (
              <form onSubmit={handleEditSubmit} className="space-y-4 max-w-2xl">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="editDate" className={labelClasses}>
                      Date
                    </label>
                    <input
                      id="editDate"
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className={inputClasses}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="editStartTime" className={labelClasses}>
                      Start Time
                    </label>
                    <input
                      id="editStartTime"
                      type="time"
                      value={editStartTime}
                      onChange={(e) => setEditStartTime(e.target.value)}
                      className={inputClasses}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="editWrapTime" className={labelClasses}>
                      Wrap Time
                    </label>
                    <input
                      id="editWrapTime"
                      type="time"
                      value={editWrapTime}
                      onChange={(e) => setEditWrapTime(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                </div>
                <LocationSelector
                  projectId={day.projectId}
                  selectedLocationId={editLocationId}
                  fallbackName={editLocationName || null}
                  fallbackAddress={editLocationAddress || null}
                  onChange={(id, name, address) => {
                    setEditLocationId(id);
                    setEditLocationName(name);
                    setEditLocationAddress(address);
                  }}
                />
                <div>
                  <label htmlFor="editNotes" className={labelClasses}>
                    Notes
                  </label>
                  <textarea
                    id="editNotes"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    rows={3}
                    className={inputClasses}
                  />
                </div>
                {error && (
                  <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
                    {error}
                  </p>
                )}
                <div className="flex gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="bg-steel text-black px-5 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
                  >
                    {submitting ? "Saving..." : "Save Changes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2.5"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="text-xl text-white font-[family-name:var(--font-heading)] uppercase tracking-wide">
                  {formatDateLong(day.date, timeZone)}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <Link
                    href={`/app/production/projects/${day.projectId}`}
                    className="text-steel hover:text-white text-sm transition-colors"
                  >
                    {day.project.title}
                  </Link>
                  {day.callSheet ? (
                    <Link
                      href={`/app/production/projects/${day.projectId}/callsheets/${day.callSheet.id}`}
                      className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full transition-opacity hover:opacity-80"
                      style={{ backgroundColor: "#4488ff20", color: "#4488ff" }}
                    >
                      Call Sheet: {day.callSheet.status}
                    </Link>
                  ) : (
                    <Link
                      href={`/app/production/projects/${day.projectId}/callsheets/new?scheduleDayId=${day.id}`}
                      className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] border border-card-border text-muted hover:text-white hover:border-steel transition-colors rounded-full"
                    >
                      + Generate Call Sheet
                    </Link>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 text-sm">
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] block mb-1">
                      Location
                    </span>
                    <span className="text-chrome">
                      {day.locationName || "TBD"}
                    </span>
                    {day.locationAddress && (
                      <span className="text-muted block text-xs mt-0.5">
                        {day.locationAddress}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] block mb-1">
                      Start Time
                    </span>
                    <span className="text-chrome">{formatTime(day.startTime)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] block mb-1">
                      Wrap Time
                    </span>
                    <span className="text-chrome">{day.wrapTime ? formatTime(day.wrapTime) : "TBD"}</span>
                  </div>
                </div>
                {day.notes && (
                  <div className="mt-4">
                    <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] block mb-1">
                      Notes
                    </span>
                    <p className="text-chrome text-sm whitespace-pre-wrap">
                      {day.notes}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Crew Assignments */}
        <div className="dashboard-card">
          <div className="dashboard-card-header flex-wrap justify-between">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Crew ({day.crewAssignments.length})
            </h2>
            <div className="flex gap-2 flex-wrap">
              {projectCrew.length > 0 && (
                <button
                  onClick={handleApplyProjectCrew}
                  className="text-[10px] uppercase tracking-widest border border-steel text-steel hover:bg-steel hover:text-black px-3 py-1 rounded transition-colors font-[family-name:var(--font-heading)]"
                >
                  Apply Project Crew
                </button>
              )}
              <button
                onClick={() => setShowCrewSelector(true)}
                className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
              >
                Choose crew
              </button>
              <button
                onClick={openManualCrew}
                className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white px-3 py-1 rounded transition-colors font-[family-name:var(--font-heading)]"
              >
                Add manually
              </button>
            </div>
          </div>

          <div className="dashboard-card-body p-0">
            {/* Manual crew form */}
            {showManualCrew && (
              <div className="p-4 border-b border-card-border bg-black/30">
                <form onSubmit={handleManualCrewSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="manual-crew-name" className={labelClasses}>Name *</label>
                      <input id="manual-crew-name" ref={manualCrewNameRef}
                        type="text"
                        placeholder="Name *"
                        value={manualCrewName}
                        onChange={(e) => setManualCrewName(e.target.value)}
                        className={inputClasses}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-crew-role" className={labelClasses}>Role *</label>
                      <input id="manual-crew-role"
                        type="text"
                        placeholder="Role *"
                        value={manualCrewRole}
                        onChange={(e) => setManualCrewRole(e.target.value)}
                        className={inputClasses}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-crew-call-time" className={labelClasses}>Call time (optional)</label>
                      <input id="manual-crew-call-time"
                        type="time"
                        value={toTimeInputValue(manualCrewCallTime)}
                        onChange={(e) => setManualCrewCallTime(e.target.value)}
                        className={inputClasses}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="manual-crew-rate" className={labelClasses}>Day rate ($, optional)</label>
                      <input id="manual-crew-rate"
                        {...MONEY_INPUT_PROPS}
                        placeholder="Day Rate"
                        value={manualCrewRate}
                        onChange={(e) => setManualCrewRate(e.target.value)}
                        className={inputClasses}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="manual-crew-notes" className={labelClasses}>Notes (optional)</label>
                      <input id="manual-crew-notes"
                        type="text"
                        placeholder="Notes"
                        value={manualCrewNotes}
                        onChange={(e) => setManualCrewNotes(e.target.value)}
                        className={inputClasses}
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="bg-steel text-black px-4 py-2 text-[10px] uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
                    >
                      Add Crew
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualCrew(false)}
                      className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Crew table */}
            {day.crewAssignments.length === 0 ? (
              <div className="px-4 py-8">
                <EmptyState
                  title="No crew assigned to this day."
                  detail="Choose crew from your directory or add someone manually for this date. These assignments feed this day's call sheet and planned cost."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-card-border">
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Name
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Role
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Call Time
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Day Rate
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Notes
                      </th>
                      <th scope="col" className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.crewAssignments.map((crew) => (
                      <tr
                        key={crew.id}
                        className="border-b border-card-border/50 hover:bg-white/5 transition-colors"
                      >
                        <td className="px-4 py-3 text-white">{crew.name}</td>
                        <td className="px-4 py-3 text-chrome">{crew.role}</td>
                        <td className="px-4 py-3 text-chrome">
                          {crew.callTime ? formatTime(crew.callTime) : "-"}
                        </td>
                        <td className="px-4 py-3 text-chrome">
                          {crew.rate != null ? `$${crew.rate}` : "-"}
                        </td>
                        <td className="px-4 py-3 text-muted text-xs">
                          {crew.notes || ""}
                        </td>
                        <td className="px-2 py-3">
                          <button
                            onClick={() => removeCrew(crew.id)}
                            className="text-red-400/60 hover:text-red-400 transition-colors text-xs"
                            title="Remove"
                            aria-label="Remove crew assignment"
                          >
                            &times;
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-card-border">
                      <td
                        colSpan={3}
                        className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] text-right"
                      >
                        Total Day Rate
                      </td>
                      <td className="px-4 py-3 text-steel font-semibold">
                        {formatDollars(totalCrewRate)}
                      </td>
                      <td colSpan={2}></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Equipment Assignments */}
        <div className="dashboard-card">
          <div className="dashboard-card-header flex-wrap justify-between">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Equipment ({day.equipmentAssignments.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setShowEquipmentSelector(true)}
                className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
              >
                Choose equipment
              </button>
              <button
                onClick={openManualEquipment}
                className="text-[10px] uppercase tracking-widest border border-card-border text-muted hover:text-white px-3 py-1 rounded transition-colors font-[family-name:var(--font-heading)]"
              >
                Add manually
              </button>
            </div>
          </div>

          <div className="dashboard-card-body p-0">
            {/* Manual equipment form */}
            {showManualEquipment && (
              <div className="p-4 border-b border-card-border bg-black/30">
                <form onSubmit={handleManualEquipmentSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="manual-equipment-name" className={labelClasses}>Item name *</label>
                      <input id="manual-equipment-name" ref={manualEquipmentNameRef}
                        type="text"
                        placeholder="Item Name *"
                        value={manualEqName}
                        onChange={(e) => setManualEqName(e.target.value)}
                        className={inputClasses}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-equipment-category" className={labelClasses}>Category (optional)</label>
                      <input id="manual-equipment-category"
                        type="text"
                        placeholder="Category"
                        value={manualEqCategory}
                        onChange={(e) => setManualEqCategory(e.target.value)}
                        className={inputClasses}
                      />
                    </div>
                    <div>
                      <label htmlFor="manual-equipment-quantity" className={labelClasses}>Quantity</label>
                      <input id="manual-equipment-quantity"
                        type="number"
                        placeholder="Quantity"
                        value={manualEqQuantity}
                        onChange={(e) => setManualEqQuantity(e.target.value)}
                        className={inputClasses}
                        min={1}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="manual-equipment-rate" className={labelClasses}>Daily rate ($, optional)</label>
                    <input id="manual-equipment-rate"
                      {...MONEY_INPUT_PROPS}
                      min={0}
                      value={manualEqRate}
                      onChange={(e) => setManualEqRate(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                  <div>
                    <label htmlFor="manual-equipment-notes" className={labelClasses}>Notes (optional)</label>
                    <input id="manual-equipment-notes"
                      type="text"
                      placeholder="Notes"
                      value={manualEqNotes}
                      onChange={(e) => setManualEqNotes(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="bg-steel text-black px-4 py-2 text-[10px] uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
                    >
                      Add Equipment
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualEquipment(false)}
                      className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Equipment table */}
            {day.equipmentAssignments.length === 0 ? (
              <div className="px-4 py-8">
                <EmptyState
                  title="No equipment assigned to this day."
                  detail="Choose your kit from your gear list or add a rental manually for this date. Quantities and daily rates feed this day's planned cost."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-card-border">
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Item Name
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Category
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Qty
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Daily Rate
                      </th>
                      <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Notes
                      </th>
                      <th scope="col" className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {day.equipmentAssignments.map((eq) => (
                      <tr
                        key={eq.id}
                        className="border-b border-card-border/50 hover:bg-white/5 transition-colors"
                      >
                        <td className="px-4 py-3 text-white">{eq.itemName}</td>
                        <td className="px-4 py-3 text-chrome">
                          {eq.category || "-"}
                        </td>
                        <td className="px-4 py-3 text-chrome">{eq.quantity}</td>
                        <td className="px-4 py-3 text-chrome">
                          {eq.dailyRate != null ? `$${eq.dailyRate}/day` : "-"}
                        </td>
                        <td className="px-4 py-3 text-muted text-xs">
                          {eq.notes || ""}
                        </td>
                        <td className="px-2 py-3">
                          <button
                            onClick={() => removeEquipment(eq.id)}
                            className="text-red-400/60 hover:text-red-400 transition-colors text-xs"
                            title="Remove"
                            aria-label="Remove equipment assignment"
                          >
                            &times;
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {totalEquipmentCost > 0 && (
                    <tfoot>
                      <tr className="border-t border-card-border">
                        <td
                          colSpan={3}
                          className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] text-right"
                        >
                          Total Equipment Cost
                        </td>
                        <td className="px-4 py-3 text-steel font-semibold">
                          {formatDollars(totalEquipmentCost)}
                        </td>
                        <td colSpan={2}></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        </div>
      </AdminPaperPage>

      {/* Crew Selector Modal */}
      {showCrewSelector && (
        <CrewSelector
          onSelectMultiple={handleCrewSelectMultiple}
          onClose={() => setShowCrewSelector(false)}
          onAddManually={openManualCrew}
          excludeIds={day.crewAssignments
            .filter((a) => a.crewMemberId)
            .map((a) => a.crewMemberId as string)}
        />
      )}

      {/* Equipment Selector Modal */}
      {showEquipmentSelector && (
        <EquipmentSelector
          inventory={inventory}
          categories={categories}
          onSelectMultiple={handleEquipmentSelectMultiple}
          onClose={() => setShowEquipmentSelector(false)}
          onAddManually={openManualEquipment}
          excludeNames={day.equipmentAssignments.map((a) => a.itemName)}
        />
      )}

      {/* Print View */}
      <PrintableScheduleDay
        date={day.date}
        timeZone={timeZone}
        projectTitle={day.project.title}
        locationName={day.locationName}
        locationAddress={day.locationAddress}
        startTime={day.startTime}
        wrapTime={day.wrapTime}
        notes={day.notes}
        crewAssignments={day.crewAssignments}
        equipmentAssignments={day.equipmentAssignments}
      />
      {ConfirmDialogEl}
    </>
  );
}
