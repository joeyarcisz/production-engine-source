"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/app/EmptyState";
import { copyText } from "@/lib/clipboard";
import {
  SHOT_INGEST_STATUSES,
  SHOT_INGEST_STATUS_LABELS,
  SHOT_LIST_WORKFLOW_STATUSES,
  SHOT_LIST_WORKFLOW_STATUS_LABELS,
  type ShotEntry,
  type ShotIngestStatus,
  type ShotListDetail,
  type ShotListWorkflowStatus,
} from "@/lib/production-types";

type CaptureExportFormat = "json" | "routing-csv" | "sidecars-jsonl" | "post-handoff-md";
type FieldFilter = "open" | "all" | "captured" | "needs-ingest" | "needs-tags" | "missing-media";
type FieldNoteDrafts = Record<string, string>;
type ShotIngestPatch = Partial<
  Pick<ShotEntry, "ingestStatus" | "sourceLabel" | "fileCount" | "missingMedia" | "ingestNotes">
>;

const INGESTED_STATUSES = new Set<ShotIngestStatus>([
  "INGESTED",
  "TAGGED",
  "IN_POST",
  "DELIVERED",
]);
const TAGGED_STATUSES = new Set<ShotIngestStatus>(["TAGGED", "IN_POST", "DELIVERED"]);

function shotIsIngested(shot: ShotEntry) {
  return INGESTED_STATUSES.has(shot.ingestStatus);
}

function shotIsTagged(shot: ShotEntry) {
  return TAGGED_STATUSES.has(shot.ingestStatus);
}

function shotHasMissingMedia(shot: ShotEntry) {
  return shot.missingMedia || shot.ingestStatus === "MISSING_MEDIA";
}

function filenameFromDisposition(disposition: string | null, fallback: string) {
  const match = disposition?.match(/filename="([^"]+)"/);
  return match?.[1] || fallback;
}

function shotMeta(shot: ShotEntry) {
  return [
    shot.size,
    shot.movement,
    shot.angle,
    shot.lens,
    shot.frameRate,
    shot.equipment,
    shot.location?.name,
  ].filter((value): value is string => Boolean(value));
}

function openShotText(shots: ShotEntry[]) {
  return shots
    .filter((shot) => !shot.completed)
    .map((shot) => {
      const meta = shotMeta(shot);
      const notes = shot.notes?.trim();
      return [
        `${shot.shotNumber}. ${shot.description}${meta.length ? ` (${meta.join(" | ")})` : ""}`,
        notes ? `   Note: ${notes}` : null,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
}

function draftStorageKey(shotListId: string) {
  return `glm-field-shot-notes:${shotListId}`;
}

function readNoteDrafts(shotListId: string): FieldNoteDrafts {
  try {
    const raw = window.localStorage.getItem(draftStorageKey(shotListId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => {
        const [shotId, notes] = entry;
        return typeof shotId === "string" && typeof notes === "string";
      }),
    );
  } catch {
    return {};
  }
}

function writeNoteDrafts(shotListId: string, drafts: FieldNoteDrafts) {
  try {
    const key = draftStorageKey(shotListId);
    if (Object.keys(drafts).length === 0) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(drafts));
  } catch {
    // Draft persistence is a field fallback; failed storage should not block work.
  }
}

function saveNoteDraft(shotListId: string, shotId: string, notes: string) {
  const drafts = readNoteDrafts(shotListId);
  drafts[shotId] = notes;
  writeNoteDrafts(shotListId, drafts);
}

function clearNoteDraft(shotListId: string, shotId: string) {
  const drafts = readNoteDrafts(shotListId);
  delete drafts[shotId];
  writeNoteDrafts(shotListId, drafts);
}

async function writeClipboardText(text: string) {
  if (!(await copyText(text))) throw new Error("Clipboard unavailable");
}

interface FieldChecklistClientProps {
  shotList: ShotListDetail;
}

export default function FieldChecklistClient({ shotList }: FieldChecklistClientProps) {
  const [shots, setShots] = useState<ShotEntry[]>(shotList.shots);
  const [workflowStatus, setWorkflowStatus] = useState<ShotListWorkflowStatus>(
    shotList.workflowStatus,
  );
  const [filter, setFilter] = useState<FieldFilter>("open");
  const [savingShotId, setSavingShotId] = useState<string | null>(null);
  const [savingNoteShotId, setSavingNoteShotId] = useState<string | null>(null);
  const [savingIngestShotId, setSavingIngestShotId] = useState<string | null>(null);
  const [savingWorkflow, setSavingWorkflow] = useState(false);
  const [captureExporting, setCaptureExporting] = useState<CaptureExportFormat | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  const capturedCount = shots.filter((shot) => shot.completed).length;
  const openCount = shots.length - capturedCount;
  const needsIngestCount = shots.filter(
    (shot) => shot.completed && !shotIsIngested(shot),
  ).length;
  const needsTagsCount = shots.filter(
    (shot) => shotIsIngested(shot) && !shotIsTagged(shot),
  ).length;
  const missingMediaCount = shots.filter(shotHasMissingMedia).length;
  const visibleShots = useMemo(() => {
    if (filter === "open") return shots.filter((shot) => !shot.completed);
    if (filter === "captured") return shots.filter((shot) => shot.completed);
    if (filter === "needs-ingest") {
      return shots.filter((shot) => shot.completed && !shotIsIngested(shot));
    }
    if (filter === "needs-tags") {
      return shots.filter((shot) => shotIsIngested(shot) && !shotIsTagged(shot));
    }
    if (filter === "missing-media") return shots.filter(shotHasMissingMedia);
    return shots;
  }, [filter, shots]);

  const showStatus = useCallback((message: string) => {
    setStatusMessage(message);
    window.setTimeout(() => setStatusMessage(""), 1800);
  }, []);

  const updateShotLocal = useCallback((shotId: string, patch: Partial<ShotEntry>) => {
    setShots((current) =>
      current.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot)),
    );
  }, []);

  const saveWorkflowStatus = useCallback(
    async (nextStatus: ShotListWorkflowStatus) => {
      if (nextStatus === workflowStatus) return;
      const previous = workflowStatus;
      setWorkflowStatus(nextStatus);
      setSavingWorkflow(true);
      try {
        const res = await fetch(`/api/production/shotlists/${shotList.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ workflowStatus: nextStatus }),
        });
        if (!res.ok) throw new Error("Failed to update workflow");
        showStatus(SHOT_LIST_WORKFLOW_STATUS_LABELS[nextStatus]);
      } catch {
        setWorkflowStatus(previous);
        showStatus("Workflow update failed");
      } finally {
        setSavingWorkflow(false);
      }
    },
    [shotList.id, showStatus, workflowStatus],
  );

  const saveShotIngestProof = useCallback(
    async (shotId: string, patch: ShotIngestPatch) => {
      const previous = shots;
      setSavingIngestShotId(shotId);
      setShots((current) =>
        current.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot)),
      );

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shotId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(patch),
          },
        );
        if (!res.ok) throw new Error("Failed to update ingest proof");
        const saved = await res.json();
        setShots((current) =>
          current.map((shot) =>
            shot.id === shotId
              ? {
                  ...shot,
                  ingestStatus: saved.ingestStatus ?? patch.ingestStatus ?? shot.ingestStatus,
                  sourceLabel:
                    saved.sourceLabel !== undefined
                      ? saved.sourceLabel
                      : patch.sourceLabel ?? shot.sourceLabel,
                  fileCount:
                    saved.fileCount !== undefined
                      ? saved.fileCount
                      : patch.fileCount ?? shot.fileCount,
                  missingMedia:
                    saved.missingMedia !== undefined
                      ? saved.missingMedia
                      : patch.missingMedia ?? shot.missingMedia,
                  ingestNotes:
                    saved.ingestNotes !== undefined
                      ? saved.ingestNotes
                      : patch.ingestNotes ?? shot.ingestNotes,
                  ingestedAt: saved.ingestedAt ?? shot.ingestedAt,
                  taggedAt: saved.taggedAt ?? shot.taggedAt,
                  deliveredAt: saved.deliveredAt ?? shot.deliveredAt,
                }
              : shot,
          ),
        );
        showStatus("Ingest proof saved");
      } catch {
        setShots(previous);
        showStatus("Ingest proof failed");
      } finally {
        setSavingIngestShotId(null);
      }
    },
    [shotList.id, shots, showStatus],
  );

  useEffect(() => {
    const drafts = readNoteDrafts(shotList.id);
    const draftEntries = Object.entries(drafts);
    if (draftEntries.length === 0) return;

    setShots((current) =>
      current.map((shot) =>
        drafts[shot.id] !== undefined ? { ...shot, notes: drafts[shot.id] } : shot,
      ),
    );
    showStatus(`${draftEntries.length} unsaved note${draftEntries.length === 1 ? "" : "s"} restored`);
  }, [shotList.id, showStatus]);

  const toggleCompleted = useCallback(
    async (shot: ShotEntry) => {
      const nextCompleted = !shot.completed;
      const previous = shots;
      setSavingShotId(shot.id);
      setShots((current) =>
        current.map((item) =>
          item.id === shot.id ? { ...item, completed: nextCompleted } : item,
        ),
      );

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shot.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ completed: nextCompleted }),
          },
        );
        if (!res.ok) throw new Error("Failed to update shot");
        showStatus(nextCompleted ? "Shot marked captured" : "Shot reopened");
      } catch {
        setShots(previous);
        showStatus("Shot update failed");
      } finally {
        setSavingShotId(null);
      }
    },
    [shotList.id, shots, showStatus],
  );

  const copyOpenShots = useCallback(async () => {
    const text = openShotText(shots);
    if (!text) {
      showStatus("No open shots");
      return;
    }
    try {
      await writeClipboardText(text);
      showStatus("Open shots copied");
    } catch {
      showStatus("Clipboard unavailable");
    }
  }, [shots, showStatus]);

  const updateShotNote = useCallback((shotId: string, notes: string) => {
    saveNoteDraft(shotList.id, shotId, notes);
    setShots((current) =>
      current.map((shot) => (shot.id === shotId ? { ...shot, notes } : shot)),
    );
  }, [shotList.id]);

  const saveShotNote = useCallback(
    async (shotId: string, notes: string) => {
      const normalizedNotes = notes.trim();
      setSavingNoteShotId(shotId);
      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shotId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ notes: normalizedNotes || null }),
          },
        );
        if (!res.ok) throw new Error("Failed to save note");
        setShots((current) =>
          current.map((shot) =>
            shot.id === shotId ? { ...shot, notes: normalizedNotes || null } : shot,
          ),
        );
        clearNoteDraft(shotList.id, shotId);
        showStatus("Note saved");
      } catch {
        saveNoteDraft(shotList.id, shotId, notes);
        showStatus("Note saved locally");
      } finally {
        setSavingNoteShotId(null);
      }
    },
    [shotList.id, showStatus],
  );

  const downloadCapturePack = useCallback(
    async (format: CaptureExportFormat) => {
      setCaptureExporting(format);
      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/capture-pack?format=${format}`,
          { credentials: "include" },
        );
        if (!res.ok) throw new Error("Failed to export capture pack");

        const blob = await res.blob();
        const fallback =
          format === "routing-csv"
            ? "shot_list_routing.csv"
            : format === "sidecars-jsonl"
            ? "shot_list_sidecars.jsonl"
            : format === "post-handoff-md"
            ? "shot_list_post_handoff.md"
            : "shot_list_capture_pack.json";
        const filename = filenameFromDisposition(
          res.headers.get("Content-Disposition"),
          fallback,
        );
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showStatus("Export started");
      } catch {
        showStatus("Export failed");
      } finally {
        setCaptureExporting(null);
      }
    },
    [shotList.id, showStatus],
  );

  return (
    <main
      className="min-h-screen bg-[#070707] text-white"
      data-testid="shotlist-field-work-surface"
    >
      <header className="sticky top-0 z-30 border-b border-card-border bg-[#070707]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <Link
                href={`/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`}
                className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
              >
                Back to shot list
              </Link>
              <h1 className="mt-1 truncate text-base uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                {shotList.title}
              </h1>
              <p className="truncate text-xs text-muted">{shotList.project.title}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={copyOpenShots}
                disabled={shots.length === 0}
                data-testid="shotlist-field-copy-open"
                className="rounded border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                Copy Open
              </button>
              <button
                type="button"
                onClick={() => downloadCapturePack("json")}
                disabled={shots.length === 0 || captureExporting !== null}
                data-testid="shotlist-field-export-json"
                className="rounded border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                Export Pack
              </button>
              <button
                type="button"
                onClick={() => downloadCapturePack("routing-csv")}
                disabled={shots.length === 0 || captureExporting !== null}
                data-testid="shotlist-field-export-routing-csv"
                className="rounded border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                File Routing
              </button>
              <button
                type="button"
                onClick={() => downloadCapturePack("sidecars-jsonl")}
                disabled={shots.length === 0 || captureExporting !== null}
                data-testid="shotlist-field-export-sidecars-jsonl"
                className="rounded border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                Metadata files
              </button>
              <button
                type="button"
                onClick={() => downloadCapturePack("post-handoff-md")}
                disabled={shots.length === 0 || captureExporting !== null}
                data-testid="shotlist-field-export-post-handoff"
                className="rounded border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-steel hover:text-white disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                Handoff to post
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {SHOT_LIST_WORKFLOW_STATUSES.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => saveWorkflowStatus(status)}
                disabled={savingWorkflow}
                data-testid={`shotlist-field-workflow-${status}`}
                className={`rounded border px-3 py-2 text-[10px] uppercase tracking-widest transition-colors disabled:cursor-not-allowed disabled:opacity-50 font-[family-name:var(--font-heading)] ${
                  workflowStatus === status
                    ? "border-steel bg-steel text-black"
                    : "border-card-border text-muted hover:border-steel hover:text-white"
                }`}
              >
                {SHOT_LIST_WORKFLOW_STATUS_LABELS[status]}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1 overflow-hidden rounded border border-card-border self-start">
              {(["open", "all", "captured", "needs-ingest", "needs-tags", "missing-media"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  data-testid={`shotlist-field-filter-${value}`}
                  className={`px-3 py-2 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] ${
                    filter === value
                      ? "bg-steel text-black"
                      : "text-muted hover:text-white"
                  }`}
                >
                  {value === "open"
                    ? `Open ${openCount}`
                    : value === "captured"
                    ? `Captured ${capturedCount}`
                    : value === "needs-ingest"
                    ? `Need Ingest ${needsIngestCount}`
                    : value === "needs-tags"
                    ? `Need Logging ${needsTagsCount}`
                    : value === "missing-media"
                    ? `Missing ${missingMediaCount}`
                    : `All ${shots.length}`}
                </button>
              ))}
            </div>

            <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {capturedCount} / {shots.length} captured
            </div>
          </div>
        </div>
      </header>

      <section className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6">
        {shots.length === 0 ? (
          // The filter opens on "open", so a list with no shots on it at all
          // read "No open shots." next to a Show All button: the two things a
          // producer standing on set reads as "the filter is hiding them".
          // Nothing is hidden, there is nothing on the list.
          <EmptyState
            title="This shot list has no shots on it."
            detail="Field mode only ticks off shots that already exist, it does not add them. Shots are written on the list itself back in the office, one row per setup, or pasted in from a CSV. Add them there and they arrive here in order, ready to mark captured."
            action={{
              label: "Open the shot list",
              href: `/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`,
            }}
          />
        ) : visibleShots.length === 0 ? (
          <div className="flex min-h-10 items-center justify-between gap-3 border border-card-border px-3 py-2 text-sm text-muted">
            <span>{filter === "open" ? "No open shots." : "No shots in this view."}</span>
            {filter !== "all" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
              >
                Show All
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-card-border border border-card-border">
            {visibleShots.map((shot) => {
              const meta = shotMeta(shot);
              const isSaving = savingShotId === shot.id;

              return (
                <div
                  key={shot.id}
                  data-testid={`shotlist-field-shot-${shot.id}`}
                  className={`flex items-start gap-3 px-3 py-4 transition-colors hover:bg-white/[0.03] ${
                    shot.completed ? "text-muted" : "text-white"
                  }`}
                >
                  <label className="mt-1 shrink-0">
                    <input
                      type="checkbox"
                      checked={shot.completed}
                      disabled={isSaving}
                      onChange={() => toggleCompleted(shot)}
                      data-testid={`shotlist-field-shot-captured-${shot.id}`}
                      aria-label={`Mark shot ${shot.shotNumber} ${
                        shot.completed ? "open" : "captured"
                      }`}
                      className="h-5 w-5 accent-steel"
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="text-sm font-semibold text-white">
                        {shot.shotNumber}
                      </span>
                      <span
                        className={`text-sm leading-6 ${
                          shot.completed ? "line-through decoration-muted/70" : ""
                        }`}
                      >
                        {shot.description}
                      </span>
                    </span>
                    {meta.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-1">
                        {meta.map((item) => (
                          <span
                            key={item}
                            className="rounded border border-card-border px-2 py-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
                          >
                            {item}
                          </span>
                        ))}
                      </span>
                    )}
                    <label className="mt-3 block">
                      <span className="mb-1 flex items-center justify-between gap-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        <span>Field Note</span>
                        {savingNoteShotId === shot.id && <span>Saving</span>}
                      </span>
                      <textarea
                        value={shot.notes ?? ""}
                        onChange={(event) => updateShotNote(shot.id, event.target.value)}
                        onBlur={(event) => saveShotNote(shot.id, event.target.value)}
                        rows={2}
                        data-testid={`shotlist-field-shot-note-${shot.id}`}
                        placeholder="Add timing, take, slate, card, or handoff note..."
                        className="w-full resize-y rounded border border-card-border bg-black/40 px-3 py-2 text-sm text-white placeholder:text-muted/60 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                      />
                    </label>
                    <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(150px,180px)_minmax(150px,1fr)_96px_auto]">
                      <label className="block">
                        <span className="mb-1 flex items-center justify-between gap-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          <span>Ingest</span>
                          {savingIngestShotId === shot.id && <span>Saving</span>}
                        </span>
                        <select
                          value={shot.ingestStatus}
                          data-testid={`shotlist-field-shot-ingest-${shot.id}`}
                          onChange={(event) =>
                            saveShotIngestProof(shot.id, {
                              ingestStatus: event.target.value as ShotIngestStatus,
                            })
                          }
                          className="h-10 w-full rounded border border-card-border bg-black/40 px-2 text-xs text-white focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                        >
                          {SHOT_INGEST_STATUSES.map((status) => (
                            <option key={status} value={status} className="bg-[#101010]">
                              {SHOT_INGEST_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Source/Card
                        </span>
                        <input
                          type="text"
                          value={shot.sourceLabel ?? ""}
                          onChange={(event) =>
                            updateShotLocal(shot.id, { sourceLabel: event.target.value })
                          }
                          onBlur={(event) =>
                            saveShotIngestProof(shot.id, {
                              sourceLabel: event.target.value.trim() || null,
                            })
                          }
                          data-testid={`shotlist-field-shot-source-${shot.id}`}
                          placeholder="A-CAM Card 02"
                          className="h-10 w-full rounded border border-card-border bg-black/40 px-3 text-sm text-white placeholder:text-muted/60 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                        />
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Files
                        </span>
                        <input
                          type="number"
                          min={0}
                          inputMode="numeric"
                          value={shot.fileCount ?? ""}
                          onChange={(event) =>
                            updateShotLocal(shot.id, {
                              fileCount:
                                event.target.value === ""
                                  ? null
                                  : Math.max(0, Number.parseInt(event.target.value, 10) || 0),
                            })
                          }
                          onBlur={(event) =>
                            saveShotIngestProof(shot.id, {
                              fileCount:
                                event.target.value === ""
                                  ? null
                                  : Math.max(0, Number.parseInt(event.target.value, 10) || 0),
                            })
                          }
                          data-testid={`shotlist-field-shot-file-count-${shot.id}`}
                          className="h-10 w-full rounded border border-card-border bg-black/40 px-3 text-sm text-white focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                        />
                      </label>

                      <label className="flex h-10 items-center gap-2 self-end rounded border border-card-border px-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        <input
                          type="checkbox"
                          checked={shotHasMissingMedia(shot)}
                          data-testid={`shotlist-field-shot-missing-${shot.id}`}
                          onChange={(event) =>
                            saveShotIngestProof(shot.id, {
                              missingMedia: event.target.checked,
                              ingestStatus: event.target.checked
                                ? "MISSING_MEDIA"
                                : shot.ingestStatus === "MISSING_MEDIA"
                                ? "NOT_RECEIVED"
                                : shot.ingestStatus,
                            })
                          }
                          className="h-4 w-4 accent-steel"
                        />
                        Missing
                      </label>
                    </div>

                    <label className="mt-2 block">
                      <span className="mb-1 block text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Ingest Note
                      </span>
                      <textarea
                        value={shot.ingestNotes ?? ""}
                        onChange={(event) =>
                          updateShotLocal(shot.id, { ingestNotes: event.target.value })
                        }
                        onBlur={(event) =>
                          saveShotIngestProof(shot.id, {
                            ingestNotes: event.target.value.trim() || null,
                          })
                        }
                        rows={2}
                        data-testid={`shotlist-field-shot-ingest-note-${shot.id}`}
                        placeholder="Missing clips, duplicate files, checksum note, editor handoff..."
                        className="w-full resize-y rounded border border-card-border bg-black/40 px-3 py-2 text-sm text-white placeholder:text-muted/60 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded border border-card-border bg-[#101010] px-3 py-2 text-xs text-white shadow-xl"
        >
          {statusMessage}
        </div>
      )}
    </main>
  );
}
