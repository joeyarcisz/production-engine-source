"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { useState, useEffect, useRef } from "react";
import type {
  ScheduleBlockEntry,
  ScheduleBlockType,
  ScheduleBlockTrack,
  LocationOption,
} from "@/lib/production-types";
import { SCHEDULE_BLOCK_TYPES } from "@/lib/production-types";
import DialogShell from "@/components/admin/DialogShell";

export interface BlockFormData {
  blockType: ScheduleBlockType;
  track: ScheduleBlockTrack;
  startTime: string;
  endTime: string;
  title: string;
  description: string;
  shotId: string | null;
  locationId: string | null;
}

interface ScheduleBlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (block: BlockFormData) => void;
  editingBlock?: ScheduleBlockEntry | null;
  shots?: { id: string; shotNumber: string; size: string | null; description: string }[];
  locations?: LocationOption[];
}

export default function ScheduleBlockModal({
  isOpen,
  onClose,
  onSave,
  editingBlock,
  shots = [],
  locations = [],
}: ScheduleBlockModalProps) {
  const [blockType, setBlockType] = useState<ScheduleBlockType>("CREW_CALL");
  const [track, setTrack] = useState<ScheduleBlockTrack>("PRODUCTION");
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("08:30");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [shotId, setShotId] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);

  // Reset form when modal opens or editingBlock changes
  useEffect(() => {
    if (!isOpen) return;

    if (editingBlock) {
      setBlockType(editingBlock.blockType);
      setTrack(editingBlock.track);
      setStartTime(editingBlock.startTime);
      setEndTime(editingBlock.endTime);
      setTitle(editingBlock.title);
      setDescription(editingBlock.description ?? "");
      setShotId(editingBlock.shotId);
      setLocationId(editingBlock.locationId);
    } else {
      setBlockType("CREW_CALL");
      setTrack("PRODUCTION");
      setStartTime("08:00");
      setEndTime("08:30");
      setTitle("Crew Call");
      setDescription("");
      setShotId(null);
      setLocationId(null);
    }
  }, [isOpen, editingBlock]);

  // Override DialogShell's default initial focus (first focusable: the block
  // type select) with the title input, which matches the prior UX.
  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => titleRef.current?.focus(), 100);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  function handleBlockTypeChange(newType: ScheduleBlockType) {
    setBlockType(newType);
    // Auto-fill title from block type label (only if title matches current type label or is empty)
    const currentTypeConfig = SCHEDULE_BLOCK_TYPES.find((t) => t.value === blockType);
    const newTypeConfig = SCHEDULE_BLOCK_TYPES.find((t) => t.value === newType);
    if (newTypeConfig && (!title || title === currentTypeConfig?.label)) {
      setTitle(newTypeConfig.label);
    }
    // Auto-set track for talent-related types
    if (["TALENT_ARRIVAL", "HMU", "WARDROBE"].includes(newType)) {
      setTrack("TALENT");
    }
    // Clear shot/location when type changes away
    if (newType !== "SHOT") setShotId(null);
    if (newType !== "COMPANY_MOVE") setLocationId(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startTime || !endTime) return;

    setSaving(true);
    try {
      await onSave({
        blockType,
        track,
        startTime,
        endTime,
        title: title.trim(),
        description: description.trim(),
        shotId: blockType === "SHOT" ? shotId : null,
        locationId: blockType === "COMPANY_MOVE" ? locationId : null,
      });
    } finally {
      setSaving(false);
    }
  }

  const currentTypeConfig = SCHEDULE_BLOCK_TYPES.find((t) => t.value === blockType);
  const headingLabel = editingBlock ? "Edit Block" : "Add Block";

  return (
    <DialogShell
      open={isOpen}
      onClose={onClose}
      title={headingLabel}
      closeLabel={`Close ${headingLabel.toLowerCase()} dialog`}
      maxWidthClass="max-w-lg"
    >
      {/* Body */}
      <form onSubmit={handleSubmit} className="space-y-4">
          {/* Block Type */}
          <div>
            <label htmlFor="schedule-block-modal-block-type" className="block text-xs uppercase tracking-widest text-muted mb-1">
              Block Type
            </label>
            <select id="schedule-block-modal-block-type"
              value={blockType}
              onChange={(e) => handleBlockTypeChange(e.target.value as ScheduleBlockType)}
              className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            >
              {SCHEDULE_BLOCK_TYPES.map((bt) => (
                <option key={bt.value} value={bt.value}>
                  {bt.label}
                </option>
              ))}
            </select>
            {currentTypeConfig && (
              <div className="flex items-center gap-2 mt-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: currentTypeConfig.color }}
                />
                <span className="text-[10px] text-muted">{currentTypeConfig.label}</span>
              </div>
            )}
          </div>

          {/* Track */}
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted mb-1">
              Track
            </label>
            <div className="flex gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="track"
                  value="PRODUCTION"
                  checked={track === "PRODUCTION"}
                  onChange={() => setTrack("PRODUCTION")}
                  className="accent-steel"
                />
                <span className="text-sm text-steel">Production</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="track"
                  value="TALENT"
                  checked={track === "TALENT"}
                  onChange={() => setTrack("TALENT")}
                  className="accent-steel"
                />
                <span className="text-sm text-steel">Talent</span>
              </label>
            </div>
          </div>

          {/* Times */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="schedule-block-modal-start-time" className="block text-xs uppercase tracking-widest text-muted mb-1">
                Start Time
              </label>
              <input id="schedule-block-modal-start-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              />
            </div>
            <div>
              <label htmlFor="schedule-block-modal-end-time" className="block text-xs uppercase tracking-widest text-muted mb-1">
                End Time
              </label>
              <input id="schedule-block-modal-end-time"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
                className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              />
            </div>
          </div>

          {/* Title */}
          <div>
            <label htmlFor="schedule-block-modal-title" className="block text-xs uppercase tracking-widest text-muted mb-1">
              Title
            </label>
            <input id="schedule-block-modal-title"
              ref={titleRef}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Block title"
              className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="schedule-block-modal-description" className="block text-xs uppercase tracking-widest text-muted mb-1">
              Description
            </label>
            <textarea id="schedule-block-modal-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Optional notes"
              className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 resize-none"
            />
          </div>

          {/* Shot Selector (only for SHOT type) */}
          {blockType === "SHOT" && shots.length > 0 && (
            <div>
              <label htmlFor="schedule-block-modal-link-shot" className="block text-xs uppercase tracking-widest text-muted mb-1">
                Link Shot
              </label>
              <select id="schedule-block-modal-link-shot"
                value={shotId ?? ""}
                onChange={(e) => setShotId(e.target.value || null)}
                className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              >
                <option value="">-- None --</option>
                {shots.map((s) => (
                  <option key={s.id} value={s.id}>
                    Shot {s.shotNumber}
                    {s.size ? ` (${s.size})` : ""}: {s.description.slice(0, 60)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Location Selector (only for COMPANY_MOVE type) */}
          {blockType === "COMPANY_MOVE" && locations.length > 0 && (
            <div>
              <label htmlFor="schedule-block-modal-destination" className="block text-xs uppercase tracking-widest text-muted mb-1">
                Destination
              </label>
              <select id="schedule-block-modal-destination"
                value={locationId ?? ""}
                onChange={(e) => setLocationId(e.target.value || null)}
                className="w-full bg-black border border-card-border text-white text-sm px-3 py-2 focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
              >
                <option value="">-- None --</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                    {loc.city ? `, ${loc.city}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center gap-3 pt-3 border-t border-card-border">
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="bg-steel text-black px-6 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)] flex items-center gap-2"
            >
              {saving && (
                <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              )}
              {saving ? "Saving..." : editingBlock ? "Update" : "Add Block"}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-2.5 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
    </DialogShell>
  );
}
