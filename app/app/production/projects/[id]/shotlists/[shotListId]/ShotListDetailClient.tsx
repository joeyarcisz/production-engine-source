"use client";

import { useState, useCallback, useEffect, useRef, useId } from "react";
import { toast } from "sonner";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import type { ShotListDetail, ShotEntry } from "@/lib/production-types";
import {
  SHOT_SIZES,
  SHOT_MOVEMENTS,
} from "@/lib/production-types";
import { ShareDocPanel } from "@/components/shared/ShareDocPanel";
import ShotSizeSilhouette from "@/components/admin/production/ShotSizeSilhouette";
import ShotExpandedSection from "@/components/admin/production/ShotExpandedSection";
import Breadcrumbs from "@/components/admin/production/Breadcrumbs";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// ── Size badge colors ──
const SIZE_COLORS: Record<string, string> = {
  ES: "bg-purple-500/20 text-purple-300 border-purple-500/30",
  WS: "bg-blue-500/20 text-blue-300 border-blue-500/30",
  FS: "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
  MFS: "bg-teal-500/20 text-teal-300 border-teal-500/30",
  MS: "bg-green-500/20 text-green-300 border-green-500/30",
  MCU: "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  CU: "bg-orange-500/20 text-orange-300 border-orange-500/30",
  ECU: "bg-red-500/20 text-red-300 border-red-500/30",
};

function SizeBadge({ size }: { size: string | null }) {
  if (!size) return null;
  const colors = SIZE_COLORS[size] || "bg-white/10 text-muted border-white/20";
  return (
    <span
      className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold border rounded ${colors}`}
    >
      {size}
    </span>
  );
}

// ── Shared CSS classes ──
const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
// ── Drag handle icon ──
function GripIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      className="w-4 h-4"
      aria-hidden="true"
    >
      <path d="M7 2a2 2 0 1 0 .001 4.001A2 2 0 0 0 7 2zm0 6a2 2 0 1 0 .001 4.001A2 2 0 0 0 7 8zm0 6a2 2 0 1 0 .001 4.001A2 2 0 0 0 7 14zm6-8a2 2 0 1 0-.001-4.001A2 2 0 0 0 13 6zm0 2a2 2 0 1 0 .001 4.001A2 2 0 0 0 13 8zm0 6a2 2 0 1 0 .001 4.001A2 2 0 0 0 13 14z" />
    </svg>
  );
}

// ── Inline editing cell type ──
interface EditingCell {
  shotId: string;
  field: "shotNumber" | "description" | "size" | "movement";
}

// ── Sortable table row ──
interface SortableRowProps {
  shot: ShotEntry;
  idx: number;
  editingCell: EditingCell | null;
  savingCell: boolean;
  onCellClick: (shotId: string, field: EditingCell["field"]) => boolean;
  onCellBlur: (shotId: string, field: EditingCell["field"], value: string) => void;
  onCellKeyDown: (
    e: React.KeyboardEvent,
    shotId: string,
    field: EditingCell["field"],
    value: string
  ) => void;
  editHref: string;
  onDelete: (shotId: string) => void;
  onToggleCompleted: (shot: ShotEntry) => void;
  isExpanded: boolean;
  onToggleExpand: (shotId: string) => void;
  shotListId: string;
  projectId: string;
  onShotUpdate: () => void;
}

function SortableRow({
  shot,
  idx,
  editingCell,
  savingCell,
  onCellClick,
  onCellBlur,
  onCellKeyDown,
  editHref,
  onDelete,
  onToggleCompleted,
  isExpanded,
  onToggleExpand,
  shotListId,
  projectId,
  onShotUpdate,
}: SortableRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: shot.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
    position: "relative",
    zIndex: isDragging ? 1 : undefined,
  };

  const [cellValue, setCellValue] = useState<string>("");
  const cellInputRef = useRef<HTMLInputElement | HTMLSelectElement | null>(null);

  useEffect(() => {
    if (!savingCell && editingCell?.shotId === shot.id) cellInputRef.current?.focus();
  }, [editingCell, savingCell, shot.id]);

  const isEditingThis = (field: EditingCell["field"]) =>
    editingCell?.shotId === shot.id && editingCell?.field === field;

  function startEdit(field: EditingCell["field"]) {
    if (!onCellClick(shot.id, field)) return;
    const current =
      field === "shotNumber"
        ? shot.shotNumber
        : field === "description"
        ? shot.description
        : field === "size"
        ? shot.size || ""
        : shot.movement || "";
    setCellValue(current);
  }

  const inlineCellInput =
    "bg-transparent border-b border-steel text-white text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 w-full min-w-[60px]";
  const inlineCellSelect =
    "bg-[#111] border border-card-border text-white text-xs focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel cursor-pointer";

  const castCount = shot._count?.castAssignments ?? 0;
  const equipCount = shot._count?.equipmentRefs ?? 0;
  const refCount = shot._count?.creativeRefs ?? 0;
  const hasData = castCount > 0 || equipCount > 0 || refCount > 0;

  return (
    <>
    <tr
      ref={setNodeRef}
      style={style}
      className={`transition-colors ${isExpanded ? "bg-white/5" : ""} ${
        shot.completed ? "opacity-50" : isDragging ? "bg-white/10" : "hover:bg-white/5"
      } ${isExpanded ? "" : "border-b border-card-border/50"}`}
    >
      {/* Drag handle */}
      <td className="px-2 py-3 text-muted hover:text-muted cursor-grab active:cursor-grabbing w-6">
        <span {...attributes} {...listeners}>
          <GripIcon />
        </span>
      </td>

      {/* Row index */}
      <td className="px-3 py-3 text-muted text-xs w-8">{idx + 1}</td>

      {/* Shot number: inline editable */}
      <td
        className={`px-3 py-3 text-white font-medium w-16 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-steel/60 ${!isEditingThis("shotNumber") ? "cursor-pointer hover:text-steel transition-colors" : ""}`}
        tabIndex={isEditingThis("shotNumber") ? -1 : 0}
        onClick={() => !isEditingThis("shotNumber") && startEdit("shotNumber")}
        onKeyDown={(e) => {
          if (isEditingThis("shotNumber") || e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            startEdit("shotNumber");
          }
        }}
      >
        {isEditingThis("shotNumber") ? (
          <input
            ref={(node) => { cellInputRef.current = node; }}
            autoFocus
            type="text"
            aria-label={`Shot ${shot.shotNumber} number`}
            readOnly={savingCell}
            value={cellValue}
            onChange={(e) => setCellValue(e.target.value)}
            onBlur={() => onCellBlur(shot.id, "shotNumber", cellValue)}
            onKeyDown={(e) => onCellKeyDown(e, shot.id, "shotNumber", cellValue)}
            className={inlineCellInput}
            style={{ width: "4rem" }}
          />
        ) : (
          <span className={shot.completed ? "line-through" : ""}>{shot.shotNumber}</span>
        )}
      </td>

      {/* Size: inline dropdown */}
      <td
        className="px-3 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-steel/60"
        tabIndex={isEditingThis("size") ? -1 : 0}
        onClick={() => !isEditingThis("size") && startEdit("size")}
        onKeyDown={(e) => {
          if (isEditingThis("size") || e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            startEdit("size");
          }
        }}
      >
        {isEditingThis("size") ? (
          <select
            ref={(node) => { cellInputRef.current = node; }}
            autoFocus
            aria-label={`Shot ${shot.shotNumber} size`}
            disabled={savingCell}
            value={cellValue}
            onChange={(e) => {
              setCellValue(e.target.value);
              onCellBlur(shot.id, "size", e.target.value);
            }}
            onBlur={() => onCellBlur(shot.id, "size", cellValue)}
            onKeyDown={(e) => onCellKeyDown(e, shot.id, "size", cellValue)}
            className={inlineCellSelect}
          >
            <option value=""></option>
            {SHOT_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        ) : (
          <span className="cursor-pointer">
            <SizeBadge size={shot.size} />
            {!shot.size && (
              <span className="text-muted text-xs hover:text-muted transition-colors"></span>
            )}
          </span>
        )}
      </td>

      {/* Movement: inline dropdown */}
      <td
        className="px-3 py-3 text-muted hidden md:table-cell focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-steel/60"
        tabIndex={isEditingThis("movement") ? -1 : 0}
        onClick={() => !isEditingThis("movement") && startEdit("movement")}
        onKeyDown={(e) => {
          if (isEditingThis("movement") || e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            startEdit("movement");
          }
        }}
      >
        {isEditingThis("movement") ? (
          <select
            ref={(node) => { cellInputRef.current = node; }}
            autoFocus
            aria-label={`Shot ${shot.shotNumber} movement`}
            disabled={savingCell}
            value={cellValue}
            onChange={(e) => {
              setCellValue(e.target.value);
              onCellBlur(shot.id, "movement", e.target.value);
            }}
            onBlur={() => onCellBlur(shot.id, "movement", cellValue)}
            onKeyDown={(e) => onCellKeyDown(e, shot.id, "movement", cellValue)}
            className={inlineCellSelect}
          >
            <option value=""></option>
            {SHOT_MOVEMENTS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <span className="cursor-pointer hover:text-white transition-colors">
            {shot.movement || "\u2014"}
          </span>
        )}
      </td>

      {/* Angle */}
      <td className="px-3 py-3 text-muted hidden md:table-cell">
        {shot.angle || "\u2014"}
      </td>

      {/* Lens */}
      <td className="px-3 py-3 text-muted hidden lg:table-cell">
        {shot.lens || "\u2014"}
      </td>

      {/* Equipment */}
      <td className="px-3 py-3 text-muted hidden lg:table-cell">
        {shot.equipment || "\u2014"}
      </td>

      {/* Description: inline editable */}
      <td
        className={`px-3 py-3 text-muted text-xs max-w-[200px] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-steel/60 ${!isEditingThis("description") ? "cursor-pointer hover:text-white transition-colors truncate" : ""} ${shot.completed ? "line-through" : ""}`}
        tabIndex={isEditingThis("description") ? -1 : 0}
        onClick={() => !isEditingThis("description") && startEdit("description")}
        onKeyDown={(e) => {
          if (isEditingThis("description") || e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            startEdit("description");
          }
        }}
      >
        {isEditingThis("description") ? (
          <input
            ref={(node) => { cellInputRef.current = node; }}
            autoFocus
            type="text"
            aria-label={`Shot ${shot.shotNumber} description`}
            readOnly={savingCell}
            value={cellValue}
            onChange={(e) => setCellValue(e.target.value)}
            onBlur={() => onCellBlur(shot.id, "description", cellValue)}
            onKeyDown={(e) => onCellKeyDown(e, shot.id, "description", cellValue)}
            className={inlineCellInput}
            style={{ width: "180px" }}
          />
        ) : (
          shot.description
        )}
      </td>

      {/* Completed */}
      <td className="px-3 py-3 text-center">
        <input
          type="checkbox"
          checked={shot.completed}
          onChange={() => onToggleCompleted(shot)}
          className="w-4 h-4 accent-steel cursor-pointer"
        />
      </td>

      {/* Badge counts */}
      <td className="px-2 py-3 hidden lg:table-cell">
        {hasData && (
          <div className="flex items-center gap-1 flex-wrap">
            {castCount > 0 && (
              <span className="text-[9px] px-1 py-0.5 bg-blue-500/15 text-blue-300 border border-blue-500/25 rounded font-[family-name:var(--font-heading)] uppercase tracking-widest">
                {castCount}c
              </span>
            )}
            {equipCount > 0 && (
              <span className="text-[9px] px-1 py-0.5 bg-amber-500/15 text-amber-300 border border-amber-500/25 rounded font-[family-name:var(--font-heading)] uppercase tracking-widest">
                {equipCount}e
              </span>
            )}
            {refCount > 0 && (
              <span className="text-[9px] px-1 py-0.5 bg-purple-500/15 text-purple-300 border border-purple-500/25 rounded font-[family-name:var(--font-heading)] uppercase tracking-widest">
                {refCount}r
              </span>
            )}
          </div>
        )}
      </td>

      {/* Actions */}
      <td className="px-3 py-3">
        <div className="flex items-center gap-1">
          {/* Expand/collapse toggle */}
          <button
            onClick={() => onToggleExpand(shot.id)}
            className={`transition-colors p-1 ${isExpanded ? "text-steel" : "text-muted hover:text-white"}`}
            title={isExpanded ? "Collapse" : "Expand details"}
            aria-label={isExpanded ? "Collapse shot details" : "Expand shot details"}
            aria-expanded={isExpanded}
          >
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className={`w-3.5 h-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </button>
          <Link
            href={editHref}
            className="text-muted hover:text-white transition-colors p-1"
            title="Edit shot"
            aria-label="Edit shot"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
              <path d="M5.433 13.917l1.262-3.155A4 4 0 017.58 9.42l6.92-6.918a2.121 2.121 0 013 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 01-.65-.65z" />
              <path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0010 3H4.75A2.75 2.75 0 002 5.75v9.5A2.75 2.75 0 004.75 18h9.5A2.75 2.75 0 0017 15.25V10a.75.75 0 00-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5z" />
            </svg>
          </Link>
          <button
            onClick={() => onDelete(shot.id)}
            disabled={editingCell !== null}
            className="text-red-400/60 hover:text-red-400 transition-colors p-1 disabled:cursor-not-allowed disabled:opacity-40"
            title={editingCell ? "Save or cancel the inline edit before deleting a shot." : "Delete shot"}
            aria-label="Delete shot"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
              <path
                fillRule="evenodd"
                d="M8.75 1A2.75 2.75 0 006 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 10.23 1.482l.149-.022.841 10.518A2.75 2.75 0 007.596 19h4.807a2.75 2.75 0 002.742-2.53l.841-10.519.149.023a.75.75 0 00.23-1.482A41.03 41.03 0 0014 4.193V3.75A2.75 2.75 0 0011.25 1h-2.5zM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4zM8.58 7.72a.75.75 0 00-1.5.06l.3 7.5a.75.75 0 101.5-.06l-.3-7.5zm4.34.06a.75.75 0 10-1.5-.06l-.3 7.5a.75.75 0 101.5.06l.3-7.5z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>
      </td>
    </tr>
    {isExpanded && (
      <tr className="border-b border-card-border">
        <td colSpan={12} className="p-0">
          <ShotExpandedSection
            shotId={shot.id}
            shotListId={shotListId}
            projectId={projectId}
            estimatedDuration={shot.estimatedDuration}
            locationId={shot.locationId}
            blockingNotes={shot.blockingNotes}
            cameraPlacement={shot.cameraPlacement}
            lightingPlotNotes={shot.lightingPlotNotes}
            initialCastCount={castCount}
            initialEquipmentCount={equipCount}
            initialCreativeRefCount={refCount}
            onUpdate={onShotUpdate}
          />
        </td>
      </tr>
    )}
    </>
  );
}

// ═══════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════

interface Props {
  shotList: ShotListDetail;
}

type CaptureExportFormat = "json" | "routing-csv" | "sidecars-jsonl" | "post-handoff-md";

function filenameFromDisposition(disposition: string | null, fallback: string) {
  const match = disposition?.match(/filename="([^"]+)"/);
  return match?.[1] || fallback;
}

export default function ShotListDetailClient({ shotList: initial }: Props) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [shotList, setShotList] = useState(initial);
  const [shots, setShots] = useState<ShotEntry[]>(initial.shots);
  const [view, setView] = useState<"list" | "grid">("list");
  const shotListHref = `/app/production/projects/${shotList.projectId}/shotlists/${shotList.id}`;
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(shotList.description || "");
  const [expandedShotId, setExpandedShotId] = useState<string | null>(null);
  const [captureExporting, setCaptureExporting] = useState<CaptureExportFormat | null>(null);

  // ── Inline cell editing state ──
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [savingCell, setSavingCell] = useState(false);
  const [cellError, setCellError] = useState("");
  const cellSaveStatus = useRef<"ready" | "saving" | "failed">("ready");
  const activeCell = useRef<EditingCell | null>(null);

  const completedCount = shots.filter((s) => s.completed).length;
  const totalCount = shots.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // ── DnD sensors ──
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    })
  );
  // Stable across hydration, unlike dnd-kit's module-counter fallback id.
  const dndId = useId();

  // ── Toggle expand/collapse ──
  const handleToggleExpand = useCallback((shotId: string) => {
    setExpandedShotId((prev) => (prev === shotId ? null : shotId));
  }, []);

  // ── Reload shots after expanded section mutates setup details ──
  const handleShotUpdate = useCallback(() => {
    // Re-fetch is not needed for setup detail saves; the expanded section manages its own form state.
    // This is a no-op hook provided for future use (e.g. router.refresh() if needed).
  }, []);

  // ── Toggle shot completion ──
  // The tick, the strikethrough, and the progress bar all moved before the
  // PATCH went out. A failure slid them back with nothing said, so on set the
  // producer read it as a mis-tap and re-tapped, and the shot count they were
  // pacing the day against was never what the server held.
  const toggleCompleted = useCallback(
    async (shot: ShotEntry) => {
      const newVal = !shot.completed;
      setShots((prev) =>
        prev.map((s) => (s.id === shot.id ? { ...s, completed: newVal } : s))
      );

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shot.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ completed: newVal }),
          }
        );
        if (!res.ok) throw new Error("Failed to update");
      } catch {
        // Revert AND say so. Nothing the producer wrote is lost by reverting a
        // checkbox, but a silent revert is indistinguishable from a mis-click.
        setShots((prev) =>
          prev.map((s) => (s.id === shot.id ? { ...s, completed: !newVal } : s))
        );
        toast.error(
          `Could not mark shot ${shot.shotNumber} ${newVal ? "done" : "not done"}. The tick went back. Try again.`,
          { id: "shot-toggle-completed" }
        );
      }
    },
    [shotList.id]
  );

  // ── Delete shot ──
  const deleteShot = useCallback(
    async (shotId: string) => {
      if (activeCell.current) return;
      if (!await confirm({ message: "Delete this shot?", destructive: true })) return;
      if (activeCell.current) return;

      const prev = shots;
      const removed = shots.find((shot) => shot.id === shotId);
      setShots((s) => s.filter((shot) => shot.id !== shotId));

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shotId}`,
          { method: "DELETE" }
        );
        if (!res.ok) throw new Error("Failed to delete");
      } catch {
        // The row was already gone from the table. It came back on failure and
        // said nothing, which reads as the row never having been removed.
        setShots(prev);
        toast.error(
          removed
            ? `Could not delete shot ${removed.shotNumber}. It is back in the list. Try again.`
            : "Could not delete that shot. It is back in the list. Try again.",
          { id: "shot-delete" }
        );
      }
    },
    [shotList.id, shots, confirm]
  );

  // ── Inline cell patch ──
  const patchCell = useCallback(
    async (shotId: string, field: EditingCell["field"], value: string) => {
      if (activeCell.current?.shotId !== shotId || activeCell.current.field !== field) return;
      if (cellSaveStatus.current === "saving") return;
      const edited = shots.find((s) => s.id === shotId);
      if (!edited) return;
      const nextValue = value.trim();
      if ((field === "shotNumber" || field === "description") && !nextValue) {
        cellSaveStatus.current = "failed";
        setCellError("Shot number and description cannot be blank. Your edit is still open. Enter a value, or press Escape to cancel.");
        return;
      }
      if ((edited[field] || "") === nextValue) {
        cellSaveStatus.current = "ready";
        activeCell.current = null;
        setCellError("");
        setEditingCell(null);
        return;
      }

      // Keep the editor and its draft mounted until the server accepts the
      // change. Enter and blur can both fire for the same save.
      cellSaveStatus.current = "saving";
      setSavingCell(true);
      setCellError("");

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots/${shotId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ [field]: nextValue || null }),
          }
        );
        if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not save this shot edit."));
        const saved = await res.json();
        setShots((current) => current.map((shot) =>
          shot.id === shotId ? { ...shot, [field]: saved[field] } : shot
        ));
        cellSaveStatus.current = "ready";
        activeCell.current = null;
        setEditingCell((current) =>
          current?.shotId === shotId && current.field === field ? null : current
        );
      } catch (error) {
        cellSaveStatus.current = "failed";
        setCellError(`${displayErrorMessage(error, "Could not save this shot edit.")} Your edit is still open. Press Enter or Tab to retry, or Escape to cancel.`);
      } finally {
        setSavingCell(false);
      }
    },
    [shotList.id, shots]
  );

  const handleCellClick = useCallback(
    (shotId: string, field: EditingCell["field"]) => {
      if (cellSaveStatus.current !== "ready") return false;
      activeCell.current = { shotId, field };
      setCellError("");
      setEditingCell({ shotId, field });
      return true;
    },
    []
  );

  const handleCellBlur = useCallback(
    (shotId: string, field: EditingCell["field"], value: string) => {
      patchCell(shotId, field, value);
    },
    [patchCell]
  );

  const handleCellKeyDown = useCallback(
    (
      e: React.KeyboardEvent,
      shotId: string,
      field: EditingCell["field"],
      value: string
    ) => {
      if (e.key === "Enter") {
        e.preventDefault();
        patchCell(shotId, field, value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (cellSaveStatus.current === "saving") return;
        cellSaveStatus.current = "ready";
        activeCell.current = null;
        setCellError("");
        setEditingCell(null);
      }
    },
    [patchCell]
  );

  // ── Drag end: reorder ──
  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = shots.findIndex((s) => s.id === active.id);
      const newIndex = shots.findIndex((s) => s.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return;

      const reordered = arrayMove(shots, oldIndex, newIndex).map((s, i) => ({
        ...s,
        sortOrder: i,
      }));
      setShots(reordered);

      try {
        const res = await fetch(
          `/api/production/shotlists/${shotList.id}/shots`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              reorder: reordered.map((s) => ({ id: s.id, sortOrder: s.sortOrder })),
            }),
          }
        );
        if (!res.ok) throw new Error("Failed to reorder");
      } catch {
        // The rows were already reordered on screen. A shooting order that was
        // never saved is the kind of thing a crew works off all morning, so the
        // list goes back to the saved order and the producer is told once.
        setShots(shots);
        toast.error("Could not save the new shot order. The list went back. Try again.", {
          id: "shot-reorder",
        });
      }
    },
    [shotList.id, shots]
  );

  // ── Save description ──
  const saveDescription = useCallback(async () => {
    try {
      const res = await fetch(`/api/production/shotlists/${shotList.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: descriptionDraft }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save the description. Try again."),
        );
      }
      setShotList((prev) => ({ ...prev, description: descriptionDraft || null }));
      setEditingDescription(false);
    } catch (err) {
      // Staying in the editor is right: it keeps the producer's draft, which
      // closing or reverting would throw away. But "keep editing" on its own
      // looks like the Save button did nothing at all.
      toast.error(displayErrorMessage(err, "Could not save the description. Try again."), {
        id: "shot-list-description",
      });
    }
  }, [shotList.id, descriptionDraft]);

  // ── Delete shot list ──
  const handleDeleteShotList = useCallback(async () => {
    if (!await confirm({ message: "Delete this entire shot list? This cannot be undone.", destructive: true })) return;
    try {
      const res = await fetch(`/api/production/shotlists/${shotList.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete");
      router.push(`/app/production/projects/${shotList.projectId}?tab=shotlists`);
      router.refresh();
    } catch {
      alert("Failed to delete shot list.");
    }
  }, [shotList.id, shotList.projectId, router, confirm]);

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
      } catch {
        alert("Failed to export capture pack.");
      } finally {
        setCaptureExporting(null);
      }
    },
    [shotList.id],
  );


  return (
    <AdminPaperPage width="wide">
      {/* Breadcrumbs */}
      <Breadcrumbs items={[
        { label: shotList.project.title, href: `/app/production/projects/${shotList.projectId}` },
        { label: "Shot Lists", href: `/app/production/projects/${shotList.projectId}?tab=shotlists` },
        { label: shotList.title },
      ]} />

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Link
              href={`/app/production/projects/${shotList.projectId}?tab=shotlists`}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
            >
              &larr; Shot Lists
            </Link>
          </div>
          <h1 className="text-lg uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {shotList.title}
          </h1>
          <div className="flex items-center gap-3 text-xs text-muted">
            {shotList.sceneNumber && (
              <span className="uppercase tracking-widest font-[family-name:var(--font-heading)]">
                Scene {shotList.sceneNumber}
              </span>
            )}
            <span className="text-card-border">|</span>
            <Link
              href={`/app/production/projects/${shotList.projectId}`}
              className="text-steel hover:text-white transition-colors"
            >
              {shotList.project.title}
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <Link
            href={`/app/production/shotlists/${shotList.id}/field`}
            className="text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-card-border rounded hover:border-steel hover:text-steel"
          >
            Field Mode
          </Link>
          <button
            onClick={() => setShowSharePanel(true)}
            className="text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-steel rounded hover:bg-steel hover:text-black"
          >
            Share Link
          </button>
          <button
            onClick={handleDeleteShotList}
            className="text-red-400 hover:text-red-300 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-3 py-1.5 border border-red-400/30 rounded hover:border-red-400"
          >
            Delete List
          </button>
        </div>
      </div>

      {/* ── Description ── */}
      <div className="dashboard-card">
        <div className="dashboard-card-body">
          {editingDescription ? (
            <div className="space-y-3">
              <textarea aria-label="Shot list description..."
                value={descriptionDraft}
                onChange={(e) => setDescriptionDraft(e.target.value)}
                rows={3}
                className={inputClasses}
                placeholder="Shot list description..."
              />
              <div className="flex gap-2">
                <button
                  onClick={saveDescription}
                  className="bg-steel text-black px-4 py-2 text-[10px] uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
                >
                  Save
                </button>
                <button
                  onClick={() => {
                    setEditingDescription(false);
                    setDescriptionDraft(shotList.description || "");
                  }}
                  className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div
              onClick={() => setEditingDescription(true)}
              className="cursor-pointer group"
            >
              <p className="text-sm text-muted group-hover:text-white transition-colors">
                {shotList.description || "Click to add description..."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ── Progress Bar ── */}
      <div className="dashboard-card">
        <div className="dashboard-card-body">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Shot Progress
            </span>
            <span className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              {completedCount} of {totalCount} completed ({progressPct}%)
            </span>
          </div>
          <div className="w-full h-2 bg-black/60 rounded-full overflow-hidden border border-card-border">
            <div
              className="h-full bg-steel transition-all duration-300 rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* ── Controls: View Toggle + Add Shot + Import ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1 border border-card-border rounded overflow-hidden self-start">
          <button
            onClick={() => setView("list")}
            disabled={editingCell !== null}
            className={`px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
              view === "list"
                ? "bg-steel text-black"
                : "text-muted hover:text-white"
            }`}
          >
            List
          </button>
          <button
            onClick={() => setView("grid")}
            disabled={editingCell !== null}
            className={`px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
              view === "grid"
                ? "bg-steel text-black"
                : "text-muted hover:text-white"
            }`}
          >
            Grid
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-start sm:justify-end">
          <button
            onClick={() => downloadCapturePack("json")}
            disabled={shots.length === 0 || captureExporting !== null}
            className="text-[10px] uppercase tracking-widest text-muted border border-card-border px-3 py-1.5 rounded hover:text-white hover:border-steel transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-[family-name:var(--font-heading)]"
          >
            Export Pack
          </button>
          <button
            onClick={() => downloadCapturePack("routing-csv")}
            disabled={shots.length === 0 || captureExporting !== null}
            className="text-[10px] uppercase tracking-widest text-muted border border-card-border px-3 py-1.5 rounded hover:text-white hover:border-steel transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-[family-name:var(--font-heading)]"
          >
            File Routing
          </button>
          <button
            onClick={() => downloadCapturePack("sidecars-jsonl")}
            disabled={shots.length === 0 || captureExporting !== null}
            className="text-[10px] uppercase tracking-widest text-muted border border-card-border px-3 py-1.5 rounded hover:text-white hover:border-steel transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-[family-name:var(--font-heading)]"
          >
            Metadata files
          </button>
          <button
            onClick={() => downloadCapturePack("post-handoff-md")}
            disabled={shots.length === 0 || captureExporting !== null}
            className="text-[10px] uppercase tracking-widest text-muted border border-card-border px-3 py-1.5 rounded hover:text-white hover:border-steel transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-[family-name:var(--font-heading)]"
          >
            Handoff to post
          </button>
          <Link
            href={`${shotListHref}/import`}
            className="text-[10px] uppercase tracking-widest text-muted border border-card-border px-3 py-1.5 rounded hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]"
          >
            Import
          </Link>
          <Link
            href={`${shotListHref}/shots/new`}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
          >
            + Add Shot
          </Link>
        </div>
      </div>

      {savingCell && <p role="status" className="text-sm text-muted">Saving shot edit…</p>}
      {cellError && <p role="alert" className="text-sm text-red-400 leading-relaxed">{cellError}</p>}

      {/* ── List View ── */}
      {view === "list" && (
        <div className="dashboard-card">
          <div className="dashboard-card-body p-0">
            {shots.length === 0 ? (
              <div className="p-8 text-center text-muted text-sm">
                No shots yet. Start with a shot number and a description. Camera details and storyboard images can be added later.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <DndContext id={dndId} sensors={sensors} onDragEnd={handleDragEnd}>
                  <SortableContext
                    items={shots.map((s) => s.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-card-border text-left">
                          <th scope="col" className="px-2 py-3 w-6" />
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal w-8">
                            #
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                            Shot
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                            Size
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal hidden md:table-cell">
                            Movement
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal hidden md:table-cell">
                            Angle
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal hidden lg:table-cell">
                            Lens
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal hidden lg:table-cell">
                            Equipment
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                            Description
                          </th>
                          <th scope="col" className="px-3 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal text-center w-10">
                            Done
                          </th>
                          <th scope="col" className="px-2 py-3 hidden lg:table-cell w-16" />
                          <th scope="col" className="px-3 py-3 w-24" />
                        </tr>
                      </thead>
                      <tbody>
                        {shots.map((shot, idx) => (
                          <SortableRow
                            key={shot.id}
                            shot={shot}
                            idx={idx}
                            editingCell={editingCell}
                            savingCell={savingCell}
                            onCellClick={handleCellClick}
                            onCellBlur={handleCellBlur}
                            onCellKeyDown={handleCellKeyDown}
                            editHref={`${shotListHref}/shots/${shot.id}`}
                            onDelete={deleteShot}
                            onToggleCompleted={toggleCompleted}
                            isExpanded={expandedShotId === shot.id}
                            onToggleExpand={handleToggleExpand}
                            shotListId={shotList.id}
                            projectId={shotList.projectId}
                            onShotUpdate={handleShotUpdate}
                          />
                        ))}
                      </tbody>
                    </table>
                  </SortableContext>
                </DndContext>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Grid / Storyboard View ── */}
      {view === "grid" && (
        <div>
          {shots.length === 0 ? (
            <div className="dashboard-card">
              <div className="dashboard-card-body p-8 text-center text-muted text-sm">
                No shots yet. Start with a shot number and a description. Camera details and storyboard images can be added later.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {shots.map((shot) => (
                <div
                  key={shot.id}
                  className={`bg-card border border-card-border rounded-lg overflow-hidden transition-all ${
                    shot.completed ? "opacity-50" : "hover:border-steel/50"
                  }`}
                >
                  {/* Storyboard frame */}
                  <div className="aspect-video bg-[#0D0D0D] border-b border-card-border relative overflow-hidden">
                    {shot.imageUrl ? (
                      <Image
                        src={shot.imageUrl}
                        alt={`Shot ${shot.shotNumber}`}
                        fill
                        className="object-cover"
                      />
                    ) : (
                      <ShotSizeSilhouette size={shot.size} />
                    )}
                  </div>

                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-white font-medium text-sm">
                          {shot.shotNumber}
                        </span>
                        <SizeBadge size={shot.size} />
                      </div>
                      <input
                        type="checkbox"
                        checked={shot.completed}
                        onChange={() => toggleCompleted(shot)}
                        className="w-4 h-4 accent-steel cursor-pointer"
                      />
                    </div>

                    {(shot.movement || shot.angle) && (
                      <div className="flex items-center gap-2 text-xs text-muted">
                        {shot.movement && <span>{shot.movement}</span>}
                        {shot.movement && shot.angle && (
                          <span className="text-card-border">|</span>
                        )}
                        {shot.angle && <span>{shot.angle}</span>}
                      </div>
                    )}

                    <p
                      className={`text-xs text-muted leading-relaxed line-clamp-2 ${
                        shot.completed ? "line-through" : ""
                      }`}
                    >
                      {shot.description}
                    </p>

                    <div className="flex items-center justify-between pt-1">
                      <Link
                        href={`${shotListHref}/shots/${shot.id}`}
                        className="text-steel hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                      >
                        Edit
                      </Link>
                      <button
                        onClick={() => deleteShot(shot.id)}
                        className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showSharePanel && (
        <ShareDocPanel
          apiPath={`/api/production/shotlists/${shotList.id}/share`}
          docLabel="Shot List"
          onClose={() => setShowSharePanel(false)}
        />
      )}
      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}
