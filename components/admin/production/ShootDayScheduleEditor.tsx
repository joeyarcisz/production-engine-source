"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import type {
  ShootDayScheduleDetail,
  ShootDayScheduleStatus,
  ScheduleBlockEntry,
  LocationOption,
  CallSheetSummary,
} from "@/lib/production-types";
import { SCHEDULE_BLOCK_TYPES } from "@/lib/production-types";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";
import { formatTime, shotSummary } from "@/lib/printable-helpers";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface ShootDayScheduleEditorProps {
  scheduleId: string;
  projectId: string;
  scheduleDayId: string;
  locations: LocationOption[];
  callSheets: CallSheetSummary[];
}

const STATUS_OPTIONS: { value: ShootDayScheduleStatus; label: string; color: string }[] = [
  { value: "DRAFT", label: "Draft", color: "#707070" },
  { value: "PUBLISHED", label: "Published", color: "#4488ff" },
  { value: "LIVE", label: "Live", color: "#44cc88" },
];

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function getBlockTypeConfig(blockType: string) {
  return SCHEDULE_BLOCK_TYPES.find((bt) => bt.value === blockType) ?? {
    label: blockType,
    color: "#e5e7eb",
    icon: "pencil",
    value: blockType,
  };
}

export default function ShootDayScheduleEditor({
  scheduleId,
  projectId,
  scheduleDayId,
  callSheets,
}: ShootDayScheduleEditorProps) {
  const pathname = usePathname();
  const [schedule, setSchedule] = useState<ShootDayScheduleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Inline editing
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  // Import state
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  // Share/Send state
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // Confirm dialog
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const projectRoot = `/app/production/projects/${projectId}`;
  const returnPath = pathname === projectRoot || !pathname
    ? `${projectRoot}?tab=schedule&day=${encodeURIComponent(scheduleDayId)}`
    : pathname.startsWith(`${projectRoot}/callsheets/`)
      ? `${pathname}#call-sheet-section-06`
      : pathname;
  const blockRouteBase = `${projectRoot}/shoot-day-schedules/${scheduleId}`;
  const returnToQuery = `returnTo=${encodeURIComponent(returnPath)}`;

  const fetchSchedule = useCallback(async () => {
    try {
      const res = await fetch(`/api/production/shoot-day-schedules/${scheduleId}`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The schedule could not be loaded. Try again."),
        );
      }
      const data: ShootDayScheduleDetail = await res.json();
      setSchedule(data);
      setTitleDraft(data.title);
      setError(null);
    } catch (err) {
      setError(
        displayErrorMessage(err, "The schedule could not be loaded. Try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [scheduleId]);

  useEffect(() => {
    fetchSchedule();
  }, [fetchSchedule]);

  // ── API Actions ────────────────────────────────────

  // Status, attached call sheet, and title are controlled by `schedule`, so a
  // failed PATCH snaps the control back to its previous value on the next
  // render. A silent snap-back reads as a mis-click, not as a failed save.
  async function handleUpdateSchedule(data: Record<string, unknown>) {
    try {
      const res = await fetch(`/api/production/shoot-day-schedules/${scheduleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save the schedule change. Try again."),
        );
      }
      await fetchSchedule();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not save the schedule change. Try again."),
      );
    }
  }

  async function handleDeleteBlock(blockId: string, blockTitle: string) {
    const ok = await confirm({
      title: "Delete Block",
      message: `Remove "${blockTitle}" from the schedule?`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(
        `/api/production/shoot-day-schedules/${scheduleId}/blocks/${blockId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not delete the block. Try again."),
        );
      }
      await fetchSchedule();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not delete the block. Try again."),
      );
    }
  }

  async function handleSendToAll() {
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch(
        `/api/production/shoot-day-schedules/${scheduleId}/send`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: true }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        const sentCount = data.sent ?? 0;
        const skippedCount = data.skipped ?? 0;
        const msg =
          sentCount === 0
            ? `No emails sent (${skippedCount} contacts had no email)`
            : `Sent to ${sentCount} recipient${sentCount !== 1 ? "s" : ""}${skippedCount > 0 ? ` (${skippedCount} skipped, no email)` : ""}`;
        setSendResult({ ok: true, msg });
      } else {
        setSendResult({ ok: false, msg: data.error || "Send failed" });
      }
    } catch {
      setSendResult({ ok: false, msg: "Send failed" });
    } finally {
      setSending(false);
    }
  }

  async function handleImportShots() {
    setImporting(true);
    setImportResult(null);
    try {
      const res = await fetch(
        `/api/production/shoot-day-schedules/${scheduleId}/import-shots`,
        { method: "POST" }
      );
      const data = await res.json();
      if (res.ok) {
        setImportResult(`Imported ${data.imported} shots (${data.blocksCreated} blocks created)`);
        await fetchSchedule();
      } else {
        setImportResult(data.error || "Import failed");
      }
    } catch {
      setImportResult("Import failed");
    } finally {
      setImporting(false);
    }
  }

  function handleTitleSave() {
    if (titleDraft.trim() && titleDraft.trim() !== schedule?.title) {
      handleUpdateSchedule({ title: titleDraft.trim() });
    }
    setEditingTitle(false);
  }

  // ── Derived data ───────────────────────────────────

  const blocks = schedule?.blocks ?? [];
  const productionBlocks = blocks.filter((b) => b.track === "PRODUCTION");
  const talentBlocks = blocks.filter((b) => b.track === "TALENT");

  // Meal penalty check: is there a MEAL_BREAK within 6 hours of first CREW_CALL?
  const crewCallBlock = blocks.find((b) => b.blockType === "CREW_CALL");
  const mealBreakBlock = blocks.find((b) => b.blockType === "MEAL_BREAK");
  let mealPenaltyWarning = false;
  if (crewCallBlock && blocks.length > 1) {
    if (!mealBreakBlock) {
      mealPenaltyWarning = true;
    } else {
      const callMinutes = timeToMinutes(crewCallBlock.startTime);
      const mealMinutes = timeToMinutes(mealBreakBlock.startTime);
      if (mealMinutes - callMinutes > 360) {
        mealPenaltyWarning = true;
      }
    }
  }

  // Total day duration
  let totalDuration = 0;
  if (blocks.length > 0) {
    const firstStart = Math.min(...blocks.map((b) => timeToMinutes(b.startTime)));
    const lastEnd = Math.max(...blocks.map((b) => timeToMinutes(b.endTime)));
    totalDuration = lastEnd - firstStart;
  }

  // ── Rendering ──────────────────────────────────────

  if (loading) {
    return (
      <div className="text-muted text-sm py-6 text-center">
        Loading schedule...
      </div>
    );
  }

  if (error && !schedule) {
    return (
      <div className="text-red-400 text-sm py-6 text-center">
        {error}
      </div>
    );
  }

  if (!schedule) return null;

  return (
    <div className="space-y-0">
      {ConfirmDialogEl}

      {/* ── Header ──────────────────────────────────── */}
      <div className="flex flex-col gap-2 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Title (inline editable) */}
          <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            {editingTitle ? (
              <input
                aria-label="Schedule title"
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleTitleSave}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleTitleSave();
                  if (e.key === "Escape") {
                    setTitleDraft(schedule.title);
                    setEditingTitle(false);
                  }
                }}
                autoFocus
                className="bg-transparent border-b border-steel text-white text-sm font-[family-name:var(--font-heading)] uppercase tracking-widest w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              />
            ) : (
              <button
                onClick={() => setEditingTitle(true)}
                className="max-w-full break-words text-white text-sm font-[family-name:var(--font-heading)] uppercase tracking-widest hover:text-steel transition-colors text-left cursor-pointer"
              >
                {schedule.title}
              </button>
            )}
          </div>

          {/* Status dropdown */}
          <select
            aria-label="Schedule status"
            value={schedule.status}
            onChange={(e) =>
              handleUpdateSchedule({ status: e.target.value as ShootDayScheduleStatus })
            }
            className="bg-black border border-card-border text-sm px-2 py-1 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 rounded-sm"
            style={{
              color: STATUS_OPTIONS.find((s) => s.value === schedule.status)?.color ?? "#707070",
            }}
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          {/* Attach to Call Sheet */}
          <select
            aria-label="Attached call sheet"
            value={schedule.callSheetId ?? ""}
            onChange={(e) =>
              handleUpdateSchedule({ callSheetId: e.target.value || null })
            }
            className="bg-black border border-card-border text-muted text-[11px] px-2 py-1 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 rounded-sm max-w-[180px]"
          >
            <option value="">Attach Call Sheet</option>
            {callSheets.map((cs) => (
              <option key={cs.id} value={cs.id}>
                {new Date(cs.shootDate).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "UTC",
                })}{" "}
                : {cs.locationName ?? "No location"} ({cs.status})
              </option>
            ))}
          </select>
        </div>

        {/* Meta line */}
        <div className="text-[10px] text-muted tracking-wider">
          {schedule.scheduleDay.date &&
            new Date(schedule.scheduleDay.date).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
            })}
          {schedule.scheduleDay.locationName && (
            <> &bull; {schedule.scheduleDay.locationName}</>
          )}
          {schedule.scheduleDay.startTime && (
            <>
              {" "}
              &bull; Call: {formatTime(schedule.scheduleDay.startTime)}
            </>
          )}
          {schedule.scheduleDay.wrapTime && (
            <> | Wrap: {formatTime(schedule.scheduleDay.wrapTime)} (est.)</>
          )}
        </div>
      </div>

      {/* ── Action bar ──────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3 mb-4 pb-3 border-b border-card-border/50">
        <Link
          href={`${blockRouteBase}/blocks/new?${returnToQuery}`}
          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] cursor-pointer"
        >
          + Add Block
        </Link>
        <button
          onClick={handleImportShots}
          disabled={importing}
          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50 cursor-pointer"
        >
          {importing ? "Importing..." : "Import from Shot List"}
        </button>
        {importResult && (
          <span className="text-[10px] text-muted ml-2">{importResult}</span>
        )}
        <span className="text-card-border">|</span>
        <button
          onClick={() => setShowSharePanel(true)}
          className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)] cursor-pointer"
        >
          Share Link
        </button>
        <button
          onClick={handleSendToAll}
          disabled={sending}
          className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50 cursor-pointer"
        >
          {sending ? "Sending..." : "Send to All"}
        </button>
        {sendResult && (
          <span
            className={`text-[10px] ml-2 ${sendResult.ok ? "text-green-400" : "text-red-400"}`}
          >
            {sendResult.msg}
          </span>
        )}
      </div>

      {/* ── Error banner ────────────────────────────── */}
      {error && (
        <div className="text-red-400 text-xs mb-3 px-2 py-1 border border-red-900/50 bg-red-900/10">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 text-red-300 hover:text-white"
          >
            dismiss
          </button>
        </div>
      )}

      {/* ── Timeline table ──────────────────────────── */}
      {blocks.length === 0 ? (
        <div className="text-muted text-sm py-8 text-center">
          No blocks yet. Add a block or import from a shot list.
        </div>
      ) : (
        <div className="border border-card-border/50 rounded-sm overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-[80px_1fr_1fr] bg-card border-b border-card-border/50">
            <div className="px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Time
            </div>
            <div className="px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] border-l border-card-border/30">
              Production ({productionBlocks.length})
            </div>
            <div className="px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] border-l border-card-border/30">
              Talent ({talentBlocks.length})
            </div>
          </div>

          {/* Block rows */}
          {blocks.map((block) => {
            const config = getBlockTypeConfig(block.blockType);
            const isMealBreak = block.blockType === "MEAL_BREAK";

            return (
              <div
                key={block.id}
                className="grid grid-cols-[80px_1fr_1fr] border-b border-card-border/30 last:border-b-0 hover:bg-white/[0.02] transition-colors group"
              >
                {/* Time column */}
                <div className="px-3 py-2 text-[11px] text-muted tabular-nums">
                  {formatTime(block.startTime)}
                </div>

                {/* Production column */}
                <div className="border-l border-card-border/30 px-2 py-1.5">
                  {(block.track === "PRODUCTION" || isMealBreak) && (
                    <BlockCard
                      block={block}
                      config={config}
                      isMealBreak={isMealBreak}
                      editHref={`${blockRouteBase}/blocks/${block.id}?${returnToQuery}`}
                      onDelete={() => handleDeleteBlock(block.id, block.title)}
                    />
                  )}
                </div>

                {/* Talent column */}
                <div className="border-l border-card-border/30 px-2 py-1.5">
                  {(block.track === "TALENT" || isMealBreak) && (
                    <BlockCard
                      block={block}
                      config={config}
                      isMealBreak={isMealBreak}
                      editHref={`${blockRouteBase}/blocks/${block.id}?${returnToQuery}`}
                      onDelete={
                        block.track === "TALENT"
                          ? () => handleDeleteBlock(block.id, block.title)
                          : undefined
                      }
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Meal penalty warning ────────────────────── */}
      {mealPenaltyWarning && (
        <div className="mt-3 px-3 py-2 border border-red-800/60 bg-red-900/15 rounded-sm flex items-center gap-2">
          <span className="text-red-400 text-sm">&#9888;</span>
          <span className="text-red-300 text-xs">
            <strong>MEAL PENALTY WARNING</strong>
            {!mealBreakBlock
              ? ": No meal break scheduled. Add a MEAL_BREAK block to avoid penalties."
              : ": Meal break is more than 6 hours after crew call. Move it earlier to avoid penalties."}
          </span>
        </div>
      )}

      {/* ── Footer ──────────────────────────────────── */}
      {blocks.length > 0 && (
        <div className="mt-3 flex items-center justify-between text-[10px] text-muted tracking-wider">
          <span>
            {blocks.length} block{blocks.length !== 1 ? "s" : ""}
          </span>
          <span>
            Total: {formatDuration(totalDuration)}
          </span>
        </div>
      )}

      {showSharePanel && (
        <ShareDocPanel
          apiPath={`/api/production/shoot-day-schedules/${scheduleId}/share`}
          docLabel="Shoot Day Schedule"
          onClose={() => setShowSharePanel(false)}
        />
      )}
    </div>
  );
}

// ── BlockCard sub-component ────────────────────────────

function BlockCard({
  block,
  config,
  isMealBreak,
  editHref,
  onDelete,
}: {
  block: ScheduleBlockEntry;
  config: { label: string; color: string; icon: string };
  isMealBreak: boolean;
  editHref: string;
  onDelete?: () => void;
}) {
  return (
    <div
      className="relative rounded-sm hover:bg-white/[0.03] transition-colors"
      style={{ borderLeft: `3px solid ${config.color}` }}
    >
      {/* Delete button */}
      {onDelete && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute top-0.5 right-0.5 w-5 h-5 flex items-center justify-center text-muted hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity text-xs cursor-pointer"
          title="Delete block"
          aria-label="Delete block"
        >
          &times;
        </button>
      )}

      <Link href={editHref} className="block min-h-11 pl-2.5 pr-7 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-steel">
      {/* Title + meal icon */}
      <div className="flex items-center gap-1.5">
        {isMealBreak && <span className="text-[10px]">&#9733;</span>}
        <span className="text-white text-xs font-medium">{block.title}</span>
      </div>

      {/* Time range */}
      <div className="text-[10px] text-muted mt-0.5">
        {formatTime(block.startTime)} – {formatTime(block.endTime)}
      </div>

      {/* Shot info */}
      {block.shot && (
        <div className="text-[10px] text-steel mt-0.5">
          Shot {shotSummary(block.shot)}
        </div>
      )}

      {/* Location info */}
      {block.location && (
        <div className="text-[10px] text-steel mt-0.5">
          &#8594; {block.location.name}
        </div>
      )}

      {/* Description */}
      {block.description && (
        <div className="text-[10px] text-muted mt-0.5 line-clamp-2">
          {block.description}
        </div>
      )}
      </Link>
    </div>
  );
}
