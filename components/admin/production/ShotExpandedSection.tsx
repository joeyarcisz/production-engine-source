"use client";

import { useState, useEffect, useCallback } from "react";
import type {
  ShotCastAssignmentEntry,
  ShotEquipmentRefEntry,
  ShotCreativeRefEntry,
} from "@/lib/production-types";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { EmptyState } from "@/components/app/EmptyState";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { readApiError } from "@/lib/safe-error";

/**
 * The three sections below are the same component three times over, and they
 * shared the same two defects.
 *
 * The writes could not report a refusal. handleAdd branched on res.ok with no
 * else, so a rejected assignment left the picker filled and the list
 * unchanged. handleRemove never bound the response at all: it awaited the
 * DELETE, ignored the answer, and reloaded, so a refused removal drew the row
 * straight back with nothing said.
 *
 * The reads were worse. `load()` called res.json() without checking res.ok, so
 * an error body parsed to a non-array, fell through `Array.isArray(x) ? x : []`
 * and rendered as an empty list. There was no catch either, so a thrown fetch
 * did the same thing by a different route. Both printed a paragraph of
 * teaching copy asserting that this shot has no cast, no gear, no references.
 * A producer reading "No equipment refs for this shot" cannot tell that from a
 * read that failed, and the pull list gets built from what they read.
 */
type Report = (message: string | null) => void;

/**
 * Returns Response | null. The null is what forces every call site to branch;
 * a version returning the response regardless would leave them all ignoring
 * it while still looking converted.
 *
 * Plain function rather than a hook, so each section keeps its own failure in
 * ordinary local state and the effect below stays legible to the compiler.
 */
async function attemptWrite(
  report: Report,
  what: string,
  run: () => Promise<Response>,
): Promise<Response | null> {
  report(null);
  try {
    const res = await run();
    if (res.ok) return res;
    report(await readApiError(res, `${what} did not save. Nothing was changed.`));
    return null;
  } catch (err) {
    console.error("[ShotExpandedSection]", what, err);
    report(loadFailureMessage(err, what));
    return null;
  }
}

/** Reads both lists, or says which one did not answer. */
async function readSectionLists(
  what: string,
  urls: [string, string],
): Promise<[unknown[], unknown[]] | string> {
  try {
    const [a, b] = await Promise.all(urls.map((u) => fetch(u)));
    if (!a.ok) return await readApiError(a, `${what} could not be loaded.`);
    if (!b.ok) return await readApiError(b, `The project list for ${what} could not be loaded.`);
    const [aData, bData] = await Promise.all([a.json(), b.json()]);
    return [Array.isArray(aData) ? aData : [], Array.isArray(bData) ? bData : []];
  } catch (err) {
    console.error("[ShotExpandedSection] read", what, err);
    return loadFailureMessage(err, what);
  }
}

function SectionFailure({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-red-300"
    >
      {message}
    </p>
  );
}

// ── Shared style tokens ──
const labelCls =
  "block text-[10px] uppercase tracking-widest text-muted mb-1.5 font-[family-name:var(--font-heading)]";
const inputCls =
  "w-full bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40";
const textareaCls =
  "w-full bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40 resize-y";

// ── Collapsible sub-section ──
function SubSection({
  title,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  badge?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-card-border/60 rounded">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-white/5 transition-colors"
      >
        <span className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-white">
          {title}
        </span>
        <div className="flex items-center gap-2">
          {badge !== undefined && badge > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 bg-steel/20 text-steel border border-steel/30 rounded font-[family-name:var(--font-heading)]">
              {badge}
            </span>
          )}
          <svg
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`w-3.5 h-3.5 text-muted transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </div>
      </button>
      {open && <div className="px-4 pb-4 pt-2 border-t border-card-border/60">{children}</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// SETUP DETAILS SECTION
// ═══════════════════════════════════════════════════════

interface SetupDetailsSectionProps {
  shotListId: string;
  shotId: string;
  estimatedDuration: number | null;
  blockingNotes: string | null;
  cameraPlacement: string | null;
  lightingPlotNotes: string | null;
  onUpdate: () => void;
}

function SetupDetailsSection({
  shotListId,
  shotId,
  estimatedDuration: initDuration,
  blockingNotes: initBlocking,
  cameraPlacement: initCameraPlacement,
  lightingPlotNotes: initLightingPlot,
  onUpdate,
}: SetupDetailsSectionProps) {
  const [duration, setDuration] = useState(initDuration ?? "");
  const [blocking, setBlocking] = useState(initBlocking ?? "");
  const [camera, setCamera] = useState(initCameraPlacement ?? "");
  const [lighting, setLighting] = useState(initLightingPlot ?? "");
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [failure, setFailure] = useState<string | null>(null);

  /**
   * This reported, briefly and without saying anything. `throw new Error
   * ("Failed")` discarded whatever the server had explained, the caught
   * branch printed "Error saving", and a setTimeout put it back to idle after
   * 2.5 seconds. A producer who looked away for three seconds came back to a
   * form full of typed text and an idle Save button, which is what an
   * untouched form looks like.
   *
   * The success flash still clears itself, because "Saved" going away is not
   * a claim about anything. A failure now stays until the next attempt.
   */
  async function handleSave() {
    setStatus("saving");
    const res = await attemptWrite(setFailure, "These shot details", () =>
      fetch(`/api/production/shotlists/${shotListId}/shots/${shotId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          estimatedDuration: duration !== "" ? Number(duration) : null,
          blockingNotes: blocking.trim() || null,
          cameraPlacement: camera.trim() || null,
          lightingPlotNotes: lighting.trim() || null,
        }),
      }),
    );
    if (!res) {
      setStatus("idle");
      return;
    }
    setStatus("saved");
    onUpdate();
    setTimeout(() => setStatus("idle"), 2000);
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="shot-expanded-section-estimated-duration-min" className={labelCls}>Estimated Duration (min)</label>
        <input id="shot-expanded-section-estimated-duration-min"
          type="number"
          min={0}
          step={1}
          value={duration}
          onChange={(e) => setDuration(e.target.value === "" ? "" : e.target.value)}
          className={inputCls}
          style={{ width: "120px" }}
          placeholder="e.g. 15"
        />
      </div>
      <div>
        <label htmlFor="shot-expanded-section-blocking-notes" className={labelCls}>Blocking Notes</label>
        <textarea id="shot-expanded-section-blocking-notes"
          rows={3}
          value={blocking}
          onChange={(e) => setBlocking(e.target.value)}
          className={textareaCls}
          placeholder="Actor positions, movement blocking..."
        />
      </div>
      <div>
        <label htmlFor="shot-expanded-section-camera-placement" className={labelCls}>Camera Placement</label>
        <textarea id="shot-expanded-section-camera-placement"
          rows={2}
          value={camera}
          onChange={(e) => setCamera(e.target.value)}
          className={textareaCls}
          placeholder="Camera A at 12 o'clock, lens height..."
        />
      </div>
      <div>
        <label htmlFor="shot-expanded-section-lighting-plot-notes" className={labelCls}>Lighting Plot Notes</label>
        <textarea id="shot-expanded-section-lighting-plot-notes"
          rows={2}
          value={lighting}
          onChange={(e) => setLighting(e.target.value)}
          className={textareaCls}
          placeholder="Key light position, backlight, diffusion..."
        />
      </div>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={handleSave}
          disabled={status === "saving"}
          className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black px-3 py-1.5 rounded hover:bg-steel/80 transition-colors disabled:opacity-50"
        >
          {status === "saving" ? "Saving..." : "Save"}
        </button>
        {status === "saved" && (
          <span className="text-[10px] text-green-400 font-[family-name:var(--font-heading)] uppercase tracking-widest">
            Saved
          </span>
        )}
      </div>
      {failure && <SectionFailure message={failure} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// CAST SECTION
// ═══════════════════════════════════════════════════════

interface CastSectionProps {
  shotListId: string;
  shotId: string;
  projectId: string;
  onCountChange: (n: number) => void;
}

function CastSection({ shotListId, shotId, projectId, onCountChange }: CastSectionProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [assignments, setAssignments] = useState<ShotCastAssignmentEntry[]>([]);
  const [projectCast, setProjectCast] = useState<
    { id: string; castMember: { name: string }; characterName: string | null }[]
  >([]);
  const [selectedId, setSelectedId] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const [failure, setFailure] = useState<string | null>(null);

  const baseUrl = `/api/production/shotlists/${shotListId}/shots/${shotId}/cast`;

  const load = useCallback(async () => {
    try {
      const result = await readSectionLists("this shot's cast", [
        baseUrl,
        `/api/production/projects/${projectId}/cast`,
      ]);
      if (typeof result === "string") {
        setFailure(result);
        return;
      }
      setFailure(null);
      const [assignData, castData] = result;
      setAssignments(assignData as ShotCastAssignmentEntry[]);
      setProjectCast(castData as typeof projectCast);
      onCountChange(assignData.length);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, projectId, onCountChange]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd() {
    if (!selectedId) return;
    setAdding(true);
    try {
      const res = await attemptWrite(setFailure, "That cast assignment", () =>
        fetch(baseUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectCastId: selectedId, notes: notes.trim() || null }),
        }),
      );
      // Leaves the picker and notes as they were. Clearing them on a refusal
      // throws away the selection the producer would have to make again.
      if (res) {
        setSelectedId("");
        setNotes("");
        load();
      }
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(assignmentId: string) {
    if (
      !(await confirm({
        message: "Remove this cast assignment from the shot?",
        destructive: true,
        confirmLabel: "Remove",
      }))
    ) {
      return;
    }
    const res = await attemptWrite(setFailure, "That cast assignment", () =>
      fetch(`${baseUrl}?assignmentId=${assignmentId}`, { method: "DELETE" }),
    );
    if (res) load();
  }

  const alreadyAssigned = new Set(assignments.map((a) => a.projectCastId));
  const available = projectCast.filter((pc) => !alreadyAssigned.has(pc.id));

  if (loading) return <p className="text-xs text-muted">Loading...</p>;

  return (
    <div className="space-y-3">
      {failure && <SectionFailure message={failure} />}
      {/* Only claims absence when the read actually answered. */}
      {assignments.length === 0 && !failure && (
        <EmptyState
          title="No cast assigned to this shot."
          detail="Assigning cast to a shot is what tells the call sheet and the schedule who is needed when. Pick them from Add Cast below, which lists the cast already on this project. If that picker is empty, add the person on the project's Cast tab first."
        />
      )}
      {assignments.map((a) => (
        <div
          key={a.id}
          className="flex items-start justify-between gap-2 py-2 border-b border-card-border/40 last:border-0"
        >
          <div className="min-w-0">
            <p className="text-xs text-white font-medium truncate">
              {a.projectCast.castMember.name}
            </p>
            {a.projectCast.characterName && (
              <p className="text-[10px] text-muted truncate">
                as {a.projectCast.characterName}
              </p>
            )}
            {a.notes && (
              <p className="text-[10px] text-muted/70 mt-0.5 truncate">{a.notes}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleRemove(a.id)}
            className="text-red-400/60 hover:text-red-400 transition-colors text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] flex-shrink-0"
          >
            Remove
          </button>
        </div>
      ))}
      {available.length > 0 && (
        <div className="space-y-2 pt-1">
          <label className={labelCls}>Add Cast</label>
          <div className="flex gap-2">
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="flex-1 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
            >
              <option value="">Select cast member...</option>
              {available.map((pc) => (
                <option key={pc.id} value={pc.id}>
                  {pc.castMember.name}
                  {pc.characterName ? ` (${pc.characterName})` : ""}
                </option>
              ))}
            </select>
            <input aria-label="Notes (optional)"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="w-36 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!selectedId || adding}
              className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black px-3 py-1.5 rounded hover:bg-steel/80 transition-colors disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>
      )}
      {available.length === 0 && projectCast.length === 0 && (
        <p className="text-[10px] text-muted/60 italic">
          No cast on this project yet. Add cast members to the project first.
        </p>
      )}
      {ConfirmDialogEl}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// EQUIPMENT SECTION
// ═══════════════════════════════════════════════════════

interface EquipmentSectionProps {
  shotListId: string;
  shotId: string;
  projectId: string;
  onCountChange: (n: number) => void;
}

function EquipmentSection({ shotListId, shotId, projectId, onCountChange }: EquipmentSectionProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [refs, setRefs] = useState<ShotEquipmentRefEntry[]>([]);
  const [projectEquip, setProjectEquip] = useState<
    { id: string; itemName: string; category: string | null }[]
  >([]);
  const [selectedId, setSelectedId] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const [failure, setFailure] = useState<string | null>(null);

  const baseUrl = `/api/production/shotlists/${shotListId}/shots/${shotId}/equipment`;

  const load = useCallback(async () => {
    try {
      const result = await readSectionLists("this shot's equipment", [
        baseUrl,
        `/api/production/projects/${projectId}/equipment`,
      ]);
      if (typeof result === "string") {
        setFailure(result);
        return;
      }
      setFailure(null);
      const [refData, equipData] = result;
      setRefs(refData as ShotEquipmentRefEntry[]);
      setProjectEquip(equipData as typeof projectEquip);
      onCountChange(refData.length);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, projectId, onCountChange]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd() {
    if (!selectedId) return;
    setAdding(true);
    try {
      const res = await attemptWrite(setFailure, "That equipment reference", () =>
        fetch(baseUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectEquipmentId: selectedId, notes: notes.trim() || null }),
        }),
      );
      if (res) {
        setSelectedId("");
        setNotes("");
        load();
      }
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(assignmentId: string) {
    if (
      !(await confirm({
        message: "Remove this equipment reference from the shot?",
        destructive: true,
        confirmLabel: "Remove",
      }))
    ) {
      return;
    }
    const res = await attemptWrite(setFailure, "That equipment reference", () =>
      fetch(`${baseUrl}?assignmentId=${assignmentId}`, { method: "DELETE" }),
    );
    if (res) load();
  }

  const alreadyAdded = new Set(refs.map((r) => r.projectEquipmentId));
  const available = projectEquip.filter((e) => !alreadyAdded.has(e.id));

  if (loading) return <p className="text-xs text-muted">Loading...</p>;

  return (
    <div className="space-y-3">
      {failure && <SectionFailure message={failure} />}
      {refs.length === 0 && !failure && (
        <EmptyState
          title="No equipment refs for this shot."
          detail="Tying gear to a shot is how the day's pull list gets built and how a missing lens is caught before the truck leaves. Pick it from Add Equipment below, which lists the gear already on this project. If that picker is empty, add the item on the project's Equipment tab first."
        />
      )}
      {refs.map((r) => (
        <div
          key={r.id}
          className="flex items-start justify-between gap-2 py-2 border-b border-card-border/40 last:border-0"
        >
          <div className="min-w-0">
            <p className="text-xs text-white font-medium truncate">
              {r.projectEquipment.itemName}
            </p>
            {r.projectEquipment.category && (
              <p className="text-[10px] text-muted truncate">{r.projectEquipment.category}</p>
            )}
            {r.notes && (
              <p className="text-[10px] text-muted/70 mt-0.5 truncate">{r.notes}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleRemove(r.id)}
            className="text-red-400/60 hover:text-red-400 transition-colors text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] flex-shrink-0"
          >
            Remove
          </button>
        </div>
      ))}
      {available.length > 0 && (
        <div className="space-y-2 pt-1">
          <label className={labelCls}>Add Equipment</label>
          <div className="flex gap-2">
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="flex-1 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
            >
              <option value="">Select equipment...</option>
              {available.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.itemName}
                  {e.category ? ` (${e.category})` : ""}
                </option>
              ))}
            </select>
            <input aria-label="Notes (optional)"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="w-36 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!selectedId || adding}
              className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black px-3 py-1.5 rounded hover:bg-steel/80 transition-colors disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>
      )}
      {available.length === 0 && projectEquip.length === 0 && (
        <p className="text-[10px] text-muted/60 italic">
          No equipment on this project yet. Add equipment to the project first.
        </p>
      )}
      {ConfirmDialogEl}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// CREATIVE REFS SECTION
// ═══════════════════════════════════════════════════════

interface CreativeRefsSectionProps {
  shotListId: string;
  shotId: string;
  projectId: string;
  onCountChange: (n: number) => void;
}

function CreativeRefsSection({
  shotListId,
  shotId,
  projectId,
  onCountChange,
}: CreativeRefsSectionProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [refs, setRefs] = useState<ShotCreativeRefEntry[]>([]);
  const [projectRefs, setProjectRefs] = useState<
    { id: string; title: string; category: string }[]
  >([]);
  const [selectedId, setSelectedId] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const [failure, setFailure] = useState<string | null>(null);

  const baseUrl = `/api/production/shotlists/${shotListId}/shots/${shotId}/creative-refs`;

  const load = useCallback(async () => {
    try {
      const result = await readSectionLists("this shot's creative references", [
        baseUrl,
        `/api/production/projects/${projectId}/references`,
      ]);
      if (typeof result === "string") {
        setFailure(result);
        return;
      }
      setFailure(null);
      const [refData, projRefData] = result;
      setRefs(refData as ShotCreativeRefEntry[]);
      setProjectRefs(projRefData as typeof projectRefs);
      onCountChange(refData.length);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, projectId, onCountChange]);

  useEffect(() => { load(); }, [load]);

  async function handleAdd() {
    if (!selectedId) return;
    setAdding(true);
    try {
      const res = await attemptWrite(setFailure, "That creative reference", () =>
        fetch(baseUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            referenceItemId: selectedId,
            notes: notes.trim() || null,
          }),
        }),
      );
      if (res) {
        setSelectedId("");
        setNotes("");
        load();
      }
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(assignmentId: string) {
    if (
      !(await confirm({
        message: "Remove this creative reference from the shot?",
        destructive: true,
        confirmLabel: "Remove",
      }))
    ) {
      return;
    }
    const res = await attemptWrite(setFailure, "That creative reference", () =>
      fetch(`${baseUrl}?assignmentId=${assignmentId}`, { method: "DELETE" }),
    );
    if (res) load();
  }

  function getRefLabel(r: ShotCreativeRefEntry): string {
    if (r.referenceItem) return r.referenceItem.title;
    if (r.treatmentFile) return r.treatmentFile.fileName;
    return "Unknown ref";
  }

  const alreadyAdded = new Set(
    refs.map((r) => r.referenceItemId).filter(Boolean)
  );
  const available = projectRefs.filter((pr) => !alreadyAdded.has(pr.id));

  if (loading) return <p className="text-xs text-muted">Loading...</p>;

  return (
    <div className="space-y-3">
      {failure && <SectionFailure message={failure} />}
      {refs.length === 0 && !failure && (
        <EmptyState
          title="No creative refs for this shot."
          detail="A creative ref is the frame, board, or treatment page the shot is meant to match, and it travels with the shot to whoever is lighting it. Pick one from Add Reference below, which lists this project's reference library. If that picker is empty, add the reference on the project's Creative tab first."
        />
      )}
      {refs.map((r) => (
        <div
          key={r.id}
          className="flex items-start justify-between gap-2 py-2 border-b border-card-border/40 last:border-0"
        >
          <div className="min-w-0">
            <p className="text-xs text-white font-medium truncate">{getRefLabel(r)}</p>
            {r.referenceItem?.category && (
              <p className="text-[10px] text-muted truncate">{r.referenceItem.category}</p>
            )}
            {r.notes && (
              <p className="text-[10px] text-muted/70 mt-0.5 truncate">{r.notes}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleRemove(r.id)}
            className="text-red-400/60 hover:text-red-400 transition-colors text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] flex-shrink-0"
          >
            Remove
          </button>
        </div>
      ))}
      {available.length > 0 && (
        <div className="space-y-2 pt-1">
          <label className={labelCls}>Add Reference</label>
          <div className="flex gap-2">
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="flex-1 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
            >
              <option value="">Select reference...</option>
              {available.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.title} ({pr.category})
                </option>
              ))}
            </select>
            <input aria-label="Notes (optional)"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes (optional)"
              className="w-36 bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted/40"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!selectedId || adding}
              className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black px-3 py-1.5 rounded hover:bg-steel/80 transition-colors disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </div>
      )}
      {available.length === 0 && projectRefs.length === 0 && (
        <p className="text-[10px] text-muted/60 italic">
          No references on this project yet. Add references in the project References tab.
        </p>
      )}
      {ConfirmDialogEl}
    </div>
  );
}

// ═══════════════════════════════════════════════════════
// MAIN EXPORTED COMPONENT
// ═══════════════════════════════════════════════════════

export interface ShotExpandedSectionProps {
  shotId: string;
  shotListId: string;
  projectId: string;
  estimatedDuration: number | null;
  locationId: string | null;
  blockingNotes: string | null;
  cameraPlacement: string | null;
  lightingPlotNotes: string | null;
  initialCastCount: number;
  initialEquipmentCount: number;
  initialCreativeRefCount: number;
  onUpdate: () => void;
}

export default function ShotExpandedSection({
  shotId,
  shotListId,
  projectId,
  estimatedDuration,
  blockingNotes,
  cameraPlacement,
  lightingPlotNotes,
  initialCastCount,
  initialEquipmentCount,
  initialCreativeRefCount,
  onUpdate,
}: ShotExpandedSectionProps) {
  // Live counts (updated when sub-sections mutate data)
  const [castCount, setCastCount] = useState(initialCastCount);
  const [equipCount, setEquipCount] = useState(initialEquipmentCount);
  const [refCount, setRefCount] = useState(initialCreativeRefCount);

  return (
    <div className="bg-card border-t border-card-border/60 px-4 py-4 space-y-3">
      <SubSection title="Setup Details" defaultOpen>
        <SetupDetailsSection
          shotListId={shotListId}
          shotId={shotId}
          estimatedDuration={estimatedDuration}
          blockingNotes={blockingNotes}
          cameraPlacement={cameraPlacement}
          lightingPlotNotes={lightingPlotNotes}
          onUpdate={onUpdate}
        />
      </SubSection>

      <SubSection title="Cast" badge={castCount}>
        <CastSection
          shotListId={shotListId}
          shotId={shotId}
          projectId={projectId}
          onCountChange={setCastCount}
        />
      </SubSection>

      <SubSection title="Equipment" badge={equipCount}>
        <EquipmentSection
          shotListId={shotListId}
          shotId={shotId}
          projectId={projectId}
          onCountChange={setEquipCount}
        />
      </SubSection>

      <SubSection title="Creative References" badge={refCount}>
        <CreativeRefsSection
          shotListId={shotListId}
          shotId={shotId}
          projectId={projectId}
          onCountChange={setRefCount}
        />
      </SubSection>
    </div>
  );
}
