"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  ScheduleBlockEntry,
  ScheduleBlockType,
  ScheduleBlockTrack,
  LocationOption,
} from "@/lib/production-types";
import { SCHEDULE_BLOCK_TYPES } from "@/lib/production-types";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

const inputClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
const labelClasses =
  "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
const selectClasses =
  "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

export interface ShotOption {
  id: string;
  shotNumber: string;
  size: string | null;
  description: string;
}

/**
 * Add and edit a shoot day schedule block. This was an overlay on the schedule
 * editor until phase M2; it now serves two routes, blocks/new and
 * blocks/[blockId], so the producer reaches it by navigation and the back
 * button returns them to the schedule they came from.
 *
 * Focus: nothing is focused programmatically. The old overlay ran a timer to
 * pull focus onto the title input, purely to override the initial focus its
 * container primitive applied. A routed page has no such container, so forcing
 * focus would only scroll the heading out of view on arrival. Natural tab order
 * starts at the block type select, which is the first choice the producer makes
 * and the one the title auto-fills from.
 */
export default function ScheduleBlockForm({
  projectId,
  scheduleId,
  backHref,
  block,
  shots = [],
  locations = [],
}: {
  projectId: string;
  scheduleId: string;
  backHref: string;
  block?: ScheduleBlockEntry;
  shots?: ShotOption[];
  locations?: LocationOption[];
}) {
  const router = useRouter();
  const isEdit = !!block;
  // The server validates backHref as a local app path. A native
  // return loads its exact section and fresh data together; push + refresh can
  // retain the previously visited call sheet's fragment in the client cache.
  const nativeSectionReturn =
    backHref.startsWith(`/app/production/projects/${projectId}/callsheets/`) &&
    backHref.includes("#call-sheet-section-");

  const [blockType, setBlockType] = useState<ScheduleBlockType>(
    block?.blockType ?? "CREW_CALL",
  );
  const [track, setTrack] = useState<ScheduleBlockTrack>(
    block?.track ?? "PRODUCTION",
  );
  const [startTime, setStartTime] = useState(block?.startTime ?? "08:00");
  const [endTime, setEndTime] = useState(block?.endTime ?? "08:30");
  const [title, setTitle] = useState(block?.title ?? "Crew Call");
  const [description, setDescription] = useState(block?.description ?? "");
  const [shotId, setShotId] = useState<string | null>(block?.shotId ?? null);
  const [locationId, setLocationId] = useState<string | null>(
    block?.locationId ?? null,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function handleBlockTypeChange(newType: ScheduleBlockType) {
    setBlockType(newType);
    // Auto-fill title from block type label (only if title matches current type label or is empty)
    const currentTypeConfig = SCHEDULE_BLOCK_TYPES.find(
      (t) => t.value === blockType,
    );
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!title.trim() || !startTime || !endTime) {
      setError("Enter a title, start time and end time before saving this block.");
      return;
    }

    setError("");
    setSaving(true);
    try {
      const url = isEdit
        ? `/api/production/shoot-day-schedules/${scheduleId}/blocks/${block!.id}`
        : `/api/production/shoot-day-schedules/${scheduleId}/blocks`;

      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blockType,
          track,
          startTime,
          endTime,
          title: title.trim(),
          description: description.trim(),
          shotId: blockType === "SHOT" ? shotId : null,
          locationId: blockType === "COMPANY_MOVE" ? locationId : null,
        }),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The block could not be saved. Try again."),
        );
      }

      if (nativeSectionReturn) {
        window.location.assign(backHref);
      } else {
        router.push(backHref);
        router.refresh();
      }
    } catch (err) {
      setError(
        displayErrorMessage(err, "The block could not be saved. Try again."),
      );
      setSaving(false);
    }
  }

  const currentTypeConfig = SCHEDULE_BLOCK_TYPES.find(
    (t) => t.value === blockType,
  );

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {isEdit ? "Edit Block" : "Add Block"}
        </h2>
      </div>

      <div className="dashboard-card-body">
        <p id="schedule-block-guide" className="text-sm text-muted leading-relaxed mb-5">
          A block is one part of the shoot day, such as crew call, a shot, lunch, or a company move.
          Choose its type and times, then give it a title the crew will recognize. Saving returns you to where you opened the schedule.
        </p>
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Block Type */}
          <div>
            <label
              htmlFor="schedule-block-form-block-type"
              className={labelClasses}
            >
              Block Type
            </label>
            <select
              id="schedule-block-form-block-type"
              value={blockType}
              onChange={(e) =>
                handleBlockTypeChange(e.target.value as ScheduleBlockType)
              }
              className={selectClasses}
              aria-describedby="schedule-block-guide"
            >
              {SCHEDULE_BLOCK_TYPES.map((bt) => (
                <option key={bt.value} value={bt.value}>
                  {bt.label}
                </option>
              ))}
            </select>
            {currentTypeConfig && (
              <div className="flex items-center gap-2 mt-2">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: currentTypeConfig.color }}
                />
                <span className="text-[10px] text-muted">
                  {currentTypeConfig.label}
                </span>
              </div>
            )}
          </div>

          {/* Track */}
          <fieldset aria-describedby="schedule-track-help">
            <legend className={labelClasses}>Track</legend>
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
            <p id="schedule-track-help" className="mt-2 text-xs text-muted leading-relaxed">
              Production shows the crew&apos;s plan. Talent shows arrival, hair and makeup, and wardrobe.
              Meal breaks appear on both tracks.
            </p>
          </fieldset>

          {/* Times */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="schedule-block-form-start-time"
                className={labelClasses}
              >
                Start Time <span className="text-steel">*</span>
              </label>
              <input
                id="schedule-block-form-start-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className={inputClasses}
              />
            </div>
            <div>
              <label
                htmlFor="schedule-block-form-end-time"
                className={labelClasses}
              >
                End Time <span className="text-steel">*</span>
              </label>
              <input
                id="schedule-block-form-end-time"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
                className={inputClasses}
              />
            </div>
          </div>

          {/* Title */}
          <div>
            <label htmlFor="schedule-block-form-title" className={labelClasses}>
              Title <span className="text-steel">*</span>
            </label>
            <input
              id="schedule-block-form-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Block title"
              className={inputClasses}
            />
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="schedule-block-form-description"
              className={labelClasses}
            >
              Description (optional)
            </label>
            <textarea
              id="schedule-block-form-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="Optional notes"
              className={`${inputClasses} resize-none`}
            />
          </div>

          {/* Shot Selector (only for SHOT type) */}
          {blockType === "SHOT" && (
            <div>
              {shots.length > 0 ? <>
              <label
                htmlFor="schedule-block-form-link-shot"
                className={labelClasses}
              >
                Link Shot (optional)
              </label>
              <select
                id="schedule-block-form-link-shot"
                value={shotId ?? ""}
                onChange={(e) => setShotId(e.target.value || null)}
                className={selectClasses}
              >
                <option value="">No linked shot</option>
                {shots.map((s) => (
                  <option key={s.id} value={s.id}>
                    Shot {s.shotNumber}
                    {s.size ? ` (${s.size})` : ""}: {s.description.slice(0, 60)}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-muted">Keep this block connected to a shot in the project. You can also leave this blank.</p>
              </> : (
                <div className="border-l-2 border-steel pl-3 text-sm text-muted leading-relaxed">
                  <p>No shots in this project yet. You can save this block without linking a shot and add the coverage later.</p>
                  <Link href={`/app/production/projects/${projectId}?tab=shotlists`} className="inline-block mt-2 text-steel underline underline-offset-4">
                    Open project shot lists
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Location Selector (only for COMPANY_MOVE type) */}
          {blockType === "COMPANY_MOVE" && (
            <div>
              {locations.length > 0 ? <>
              <label
                htmlFor="schedule-block-form-destination"
                className={labelClasses}
              >
                Destination (optional)
              </label>
              <select
                id="schedule-block-form-destination"
                value={locationId ?? ""}
                onChange={(e) => setLocationId(e.target.value || null)}
                className={selectClasses}
              >
                <option value="">No linked destination</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                    {loc.city ? `, ${loc.city}` : ""}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-muted">Choose a location already linked to this project, or put the address in the description for now.</p>
              </> : (
                <div className="border-l-2 border-steel pl-3 text-sm text-muted leading-relaxed">
                  <p>No locations linked to this project. Describe the destination above to keep planning, or add a project location first.</p>
                  <Link href={`/app/production/projects/${projectId}?tab=locations`} className="inline-block mt-2 text-steel underline underline-offset-4">
                    Open project locations
                  </Link>
                </div>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="text-red-400 text-sm leading-relaxed">
              {error}
              {" Your block details are still here. Correct them or try saving again."}
            </p>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-2 flex-wrap">
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {saving ? "Saving..." : isEdit ? "Save Changes & Return" : "Add Block & Return"}
            </button>

            {nativeSectionReturn ? (
              <a
                href={backHref}
                className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
              >
                Cancel
              </a>
            ) : <Link
              href={backHref}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </Link>}
          </div>
        </form>
      </div>
    </div>
  );
}
