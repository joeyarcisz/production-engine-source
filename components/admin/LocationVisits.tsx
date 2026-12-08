"use client";

import { useCallback, useEffect, useState } from "react";
import { LocationVisitType } from "@prisma/client";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import { todayIsoInBrowserZone } from "@/lib/dates";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { revealField } from "@/lib/reveal-field";
import {
  LOCATION_VISIT_TYPES,
  locationVisitTypeLabel,
} from "@/lib/location-visits";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

interface LocationVisit {
  id: string;
  locationId: string;
  type: LocationVisitType;
  scheduledAt: string;
  completedAt: string | null;
  notes: string | null;
}

/**
 * Scheduling a tech scout or a recce against a location this project uses.
 *
 * Both events existed in the database and nowhere else. TechScout and Recce
 * were byte-identical models with four routes between them, no GET on either
 * collection, and no page, component or lib that read or wrote either one. A
 * producer could not book a scout, and could not have seen one if a row had
 * somehow appeared. They are one LocationVisit with a type now.
 *
 * Mounted from the Locations tab inside an expanded location card, so it only
 * loads when a producer has that location open.
 */
export default function LocationVisits({
  projectId,
  locationId,
  locationName,
}: {
  projectId: string;
  locationId: string;
  /** Names the location in the removal confirmation. */
  locationName: string;
}) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  // A closed job keeps its visits on the record but books and changes none;
  // the visit routes refuse it too.
  const closed = useProjectClosed();
  const [visits, setVisits] = useState<LocationVisit[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** A failed GET, kept apart from a failed write so it can own the region. */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newType, setNewType] = useState<LocationVisitType>(
    LocationVisitType.TECH_SCOUT,
  );
  const [newDate, setNewDate] = useState(todayIsoInBrowserZone());
  const [newNotes, setNewNotes] = useState("");
  const [scheduling, setScheduling] = useState(false);

  /** Notes being edited, keyed by visit. Absent means the row is not dirty. */
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const collectionUrl = `/api/production/projects/${projectId}/locations/visits`;

  // A failed load must not leave the list empty and silent. "No visits" is a
  // real and common answer here, so an unreported 500 would read as "nobody
  // has booked a scout" on a location that has one on the calendar.
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(collectionUrl, { credentials: "include" });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Scouts and recces could not be loaded."),
        );
      }
      // The route answers with the whole project's visits, so this card keeps
      // only its own location's.
      const all = (await res.json()) as LocationVisit[];
      setVisits(all.filter((visit) => visit.locationId === locationId));
    } catch (err) {
      setLoadError(loadFailureMessage(err, "scouts and recces"));
    } finally {
      setLoaded(true);
    }
  }, [collectionUrl, locationId]);

  useEffect(() => {
    // The loader owns its own loaded and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void load();
  }, [load]);

  const dateFieldId = `visit-new-date-${locationId}`;

  async function schedule() {
    if (!newDate) {
      setError("Pick a date for the visit");
      revealField(document.getElementById(dateFieldId));
      return;
    }
    setScheduling(true);
    setError(null);
    try {
      const res = await fetch(collectionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          locationId,
          type: newType,
          scheduledAt: newDate,
          notes: newNotes,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Unable to schedule this visit");
        return;
      }
      setNewNotes("");
      await load();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The visit could not be scheduled. Try again.",
        ),
      );
    } finally {
      setScheduling(false);
    }
  }

  async function patch(visitId: string, body: Record<string, string | null>) {
    setBusyId(visitId);
    try {
      const res = await fetch(`${collectionUrl}/${visitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error || "Unable to update this visit");
        return;
      }
      await load();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "The visit could not be updated. Try again."),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function remove(visit: LocationVisit) {
    const ok = await confirm({
      message: `Remove the ${locationVisitTypeLabel(
        visit.type,
      ).toLowerCase()} booked at ${locationName} for ${visitDayLabel(
        visit.scheduledAt,
      )}? Its notes go with it.`,
    });
    if (!ok) return;

    setBusyId(visit.id);
    try {
      const res = await fetch(`${collectionUrl}/${visit.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        toast.error("Unable to remove this visit");
        return;
      }
      setVisits((prev) => prev.filter((row) => row.id !== visit.id));
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "The visit could not be removed. Try again."),
      );
    } finally {
      setBusyId(null);
    }
  }

  const inputClass =
    "bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
  const actionClass =
    "text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-steel hover:text-white transition-colors disabled:opacity-50";

  return (
    <div>
      <p className="text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
        Scouts and Recces{loaded && !loadError ? ` (${visits.length})` : ""}
      </p>
      <p className="text-xs text-muted mb-3">
        {closed
          ? "This project is closed. Its scouts and recces are kept here as they were left."
          : "Book the crew walk and the creative walk against this location, then mark each one complete once it has happened. A visit can only be booked against a location already linked to the project."}
      </p>

      {loadError ? (
        <LoadFailureNotice
          what="scouts and recces"
          detail={loadError}
          onRetry={() => void load()}
        />
      ) : !loaded ? (
        <p className="text-xs text-muted mb-3">Loading visits...</p>
      ) : (
        <>
          {visits.length > 0 && (
            <div className="space-y-2 mb-3">
              {visits.map((visit) => {
                const draft = noteDrafts[visit.id];
                const notesDirty =
                  draft !== undefined && draft !== (visit.notes ?? "");
                return (
                  <div
                    key={visit.id}
                    className="border border-card-border/50 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-white">
                        {locationVisitTypeLabel(visit.type)}
                      </span>
                      <span className="text-sm text-white">
                        {visitDayLabel(visit.scheduledAt)}
                      </span>
                      <span
                        className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${
                          visit.completedAt ? "text-emerald-300" : "text-muted"
                        }`}
                      >
                        {visit.completedAt
                          ? `Completed ${visitDayLabel(visit.completedAt)}`
                          : "Scheduled"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        htmlFor={`visit-date-${visit.id}`}
                        className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
                      >
                        Date
                      </label>
                      <input
                        id={`visit-date-${visit.id}`}
                        type="date"
                        value={visit.scheduledAt.slice(0, 10)}
                        disabled={closed || busyId === visit.id}
                        onChange={(e) =>
                          e.target.value &&
                          patch(visit.id, { scheduledAt: e.target.value })
                        }
                        className={inputClass}
                      />
                      {closed ? null : visit.completedAt ? (
                        <button
                          type="button"
                          disabled={busyId === visit.id}
                          onClick={() => patch(visit.id, { completedAt: null })}
                          className={actionClass}
                        >
                          Reopen
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === visit.id}
                          onClick={() =>
                            patch(visit.id, {
                              completedAt: todayIsoInBrowserZone(),
                            })
                          }
                          className={actionClass}
                        >
                          Mark complete
                        </button>
                      )}
                      {!closed && (
                        <button
                          type="button"
                          disabled={busyId === visit.id}
                          onClick={() => remove(visit)}
                          className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-red-400/60 hover:text-red-400 transition-colors disabled:opacity-50"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-start gap-2">
                      <textarea
                        aria-label={`Notes for the ${locationVisitTypeLabel(
                          visit.type,
                        ).toLowerCase()} on ${visitDayLabel(visit.scheduledAt)}`}
                        value={draft ?? visit.notes ?? ""}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [visit.id]: e.target.value,
                          }))
                        }
                        rows={2}
                        readOnly={closed}
                        placeholder="What came out of the walk..."
                        className={`${inputClass} flex-1 min-w-[200px] resize-y`}
                      />
                      {notesDirty && (
                        <button
                          type="button"
                          disabled={busyId === visit.id}
                          onClick={async () => {
                            await patch(visit.id, { notes: draft });
                            setNoteDrafts((prev) => {
                              const next = { ...prev };
                              delete next[visit.id];
                              return next;
                            });
                          }}
                          className={actionClass}
                        >
                          Save notes
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {closed && visits.length === 0 && (
            <p className="text-xs text-muted mb-3">
              No scouts or recces were booked here.
            </p>
          )}

          {/* Scheduling stays behind the list on purpose. A producer who
              cannot see what is already booked would be booking blind. */}
          {!closed && (
            <div className="border border-card-border/50 p-3 space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor={`visit-type-${locationId}`}
                    className="block text-[10px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]"
                  >
                    Visit
                  </label>
                  <select
                    id={`visit-type-${locationId}`}
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value as LocationVisitType)
                    }
                    className={`${inputClass} appearance-none cursor-pointer`}
                  >
                    {LOCATION_VISIT_TYPES.map((entry) => (
                      <option key={entry.value} value={entry.value}>
                        {entry.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={dateFieldId}
                    className="block text-[10px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]"
                  >
                    Date
                  </label>
                  <input
                    id={dateFieldId}
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <button
                  type="button"
                  disabled={scheduling}
                  onClick={schedule}
                  className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                >
                  {scheduling ? "Scheduling..." : "Schedule"}
                </button>
              </div>
              {error && (
                <p role="alert" className="text-xs text-red-300">
                  {error}
                </p>
              )}
              <input
                aria-label="Notes for the visit being scheduled"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Who is going, what to check..."
                className={`${inputClass} w-full`}
              />
              <p className="text-[10px] text-muted">
                {
                  LOCATION_VISIT_TYPES.find((entry) => entry.value === newType)
                    ?.hint
                }
              </p>
            </div>
          )}
        </>
      )}

      {ConfirmDialogEl}
    </div>
  );
}

/**
 * A stored visit date, rendered as the day it was booked for.
 *
 * The date input sends a bare `YYYY-MM-DD`, which the route stores as UTC
 * midnight, so this reads it back in UTC. Formatting it in the browser's zone
 * would show the day before for anyone west of Greenwich, which is the same
 * class of off-by-one `todayIsoInBrowserZone` exists to avoid.
 */
function visitDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
