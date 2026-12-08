"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { formatAdminDate } from "@/lib/dates";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import {
  DELIVERABLE_ENTRY_ANCHOR_ID,
  deliverableNoteLines,
} from "@/lib/deliverable-entry";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import {
  type DeliverableReviewSummary,
  deriveDeliverableAttention,
  summarizeDeliverables,
} from "@/lib/deliverable-attention";

// ── Types ──

interface MediaDrive {
  id: string;
  label: string;
  format: string;
  capacity: string;
  cameraSource: string;
  shootDay: string | null;
  scheduleDayId: string | null;
  backupStatus: string;
  shippingTracker: string | null;
  recipient: string | null;
  notes: string | null;
  createdAt: string;
}

interface Deliverable {
  id: string;
  title: string;
  description: string | null;
  format: string | null;
  duration: string | null;
  platform: string | null;
  status: string;
  deliverySpecs: Record<string, string> | null;
  dueDate: string | null;
  deliveredAt: string | null;
  notes: string | null;
  sortOrder: number;
  review?: DeliverableReviewSummary | null;
}

// ── Constants ──

const BACKUP_STATUSES = [
  { value: "PRIMARY", label: "Main copy", color: "#2f6b7a" },
  { value: "MIRRORED", label: "Backup copy", color: "#3b654d" },
  { value: "SHIPPED", label: "Shipped", color: "#8a6228" },
  { value: "RECEIVED", label: "Received", color: "#3b654d" },
];

const DELIVERABLE_STATUSES = [
  { value: "NOT_STARTED", label: "Not Started", color: "#4a5560" },
  { value: "IN_PRODUCTION", label: "In Production", color: "#2f6b7a" },
  { value: "IN_EDIT", label: "In Edit", color: "#5b4a6b" },
  { value: "IN_REVIEW", label: "In Review", color: "#8a6228" },
  { value: "REVISION", label: "Revision", color: "#7e2f2f" },
  { value: "APPROVED", label: "Approved", color: "#3b654d" },
  { value: "DELIVERED", label: "Delivered", color: "#3b654d" },
];

const CAMERA_SOURCES = [
  "V-Raptor",
  "Komodo-X",
  "Ember S5K",
  "Drone",
  "Action Cam",
  "Other",
];

function backupConfig(status: string) {
  return BACKUP_STATUSES.find((s) => s.value === status) ?? BACKUP_STATUSES[0];
}

function deliverableConfig(status: string) {
  return DELIVERABLE_STATUSES.find((s) => s.value === status) ?? DELIVERABLE_STATUSES[0];
}

function formatDate(iso: string) {
  return formatAdminDate(iso);
}

function isUrlLike(str: string) {
  return str.startsWith("http://") || str.startsWith("https://") || str.startsWith("www.");
}

// ── Component ──

export interface MediaTabProps {
  projectId: string;
  /**
   * True when the producer arrived from the Overview deliverables control. The
   * entry form opens and the section scrolls into view.
   */
  initialShowDeliverableForm?: boolean;
  /**
   * The project's free-text deliverable notes, shown beside the form as
   * reference. Nothing parses them into rows: producers write shorthand a
   * parser would guess wrong on, and a wrong row is worse than no row.
   */
  deliverableNotes?: string | null;
}

export default function MediaTab({
  projectId,
  initialShowDeliverableForm = false,
  deliverableNotes = null,
}: MediaTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  // Drives state
  const [drives, setDrives] = useState<MediaDrive[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(true);
  const [drivesError, setDrivesError] = useState<string | null>(null);
  const [showDriveForm, setShowDriveForm] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [editingDriveId, setEditingDriveId] = useState<string | null>(null);

  // Drive form state
  const [dLabel, setDLabel] = useState("");
  const [dFormat, setDFormat] = useState("");
  const [dCapacity, setDCapacity] = useState("");
  const [dCameraSource, setDCameraSource] = useState("V-Raptor");
  const [dShootDay, setDShootDay] = useState("");
  const [dBackupStatus, setDBackupStatus] = useState("PRIMARY");
  const [dShippingTracker, setDShippingTracker] = useState("");
  const [dRecipient, setDRecipient] = useState("");
  const [dNotes, setDNotes] = useState("");
  const [dSaving, setDSaving] = useState(false);

  // Deliverables state
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  const [loadingDeliverables, setLoadingDeliverables] = useState(true);
  const [deliverablesError, setDeliverablesError] = useState<string | null>(null);
  const [showDelForm, setShowDelForm] = useState(initialShowDeliverableForm);
  const [expandedDelId, setExpandedDelId] = useState<string | null>(null);
  const [expandedDelDetail, setExpandedDelDetail] = useState<Deliverable | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Deliverable form state
  const [delTitle, setDelTitle] = useState("");
  const [delFormat, setDelFormat] = useState("");
  const [delDuration, setDelDuration] = useState("");
  const [delPlatform, setDelPlatform] = useState("");
  const [delStatus, setDelStatus] = useState("NOT_STARTED");
  const [delDueDate, setDelDueDate] = useState("");
  const [delNotes, setDelNotes] = useState("");
  const [delSaving, setDelSaving] = useState(false);

  // Edit deliverable state (for expanded detail)
  const [editDelTitle, setEditDelTitle] = useState("");
  const [editDelDescription, setEditDelDescription] = useState("");
  const [editDelFormat, setEditDelFormat] = useState("");
  const [editDelDuration, setEditDelDuration] = useState("");
  const [editDelPlatform, setEditDelPlatform] = useState("");
  const [editDelStatus, setEditDelStatus] = useState("");
  const [editDelDueDate, setEditDelDueDate] = useState("");
  const [editDelNotes, setEditDelNotes] = useState("");
  const [editDelSpecs, setEditDelSpecs] = useState("");
  const [editDelSaving, setEditDelSaving] = useState(false);

  // ── Fetch on mount ──
  //
  // Both lists used to be fetched from a `useState(() => ...)` mount hack
  // whose only failure handling was turning the spinner off. The list stayed
  // at its initial empty array, so a 500 rendered the same onboarding copy as
  // a project with nothing logged against it: a DIT reading "No media drives
  // tracked yet" had no way to tell that from the drive records being gone.
  // There was no status check either, so a non-ok response whose body parsed
  // never reached the catch at all.
  const loadDrives = useCallback(async () => {
    setLoadingDrives(true);
    setDrivesError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/media/drives`,
        { credentials: "include" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Media drives could not be loaded."),
        );
      }
      const data = await res.json();
      setDrives(Array.isArray(data) ? data : []);
    } catch (error) {
      setDrives([]);
      setDrivesError(loadFailureMessage(error, "media drives"));
    } finally {
      setLoadingDrives(false);
    }
  }, [projectId]);

  const loadDeliverables = useCallback(async () => {
    setLoadingDeliverables(true);
    setDeliverablesError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/deliverables`,
        { credentials: "include" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Deliverables could not be loaded."),
        );
      }
      const data = await res.json();
      setDeliverables(Array.isArray(data) ? data : []);
    } catch (error) {
      setDeliverables([]);
      setDeliverablesError(loadFailureMessage(error, "deliverables"));
    } finally {
      setLoadingDeliverables(false);
    }
  }, [projectId]);

  useEffect(() => {
    // The loader raises its own loading flag before it awaits, the same shape
    // the fixed talent call sheet client uses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDrives();
  }, [loadDrives]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDeliverables();
  }, [loadDeliverables]);

  // Arriving from the Overview deliverables control lands on the Media tab
  // above the fold, with the deliverables section further down. Bring it into
  // view so the open form is where the producer is looking.
  useEffect(() => {
    if (!initialShowDeliverableForm) return;
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(DELIVERABLE_ENTRY_ANCHOR_ID)
        ?.scrollIntoView({ block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialShowDeliverableForm]);

  const noteLines = deliverableNoteLines(deliverableNotes);

  // ── Drive handlers ──

  const resetDriveForm = useCallback(() => {
    setDLabel("");
    setDFormat("");
    setDCapacity("");
    setDCameraSource("V-Raptor");
    setDShootDay("");
    setDBackupStatus("PRIMARY");
    setDShippingTracker("");
    setDRecipient("");
    setDNotes("");
    setEditingDriveId(null);
  }, []);

  const handleCreateDrive = useCallback(async () => {
    if (!dLabel.trim() || !dFormat.trim() || !dCapacity.trim()) return;
    setDSaving(true);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/media/drives`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          label: dLabel,
          format: dFormat,
          capacity: dCapacity,
          cameraSource: dCameraSource,
          shootDay: dShootDay || undefined,
          backupStatus: dBackupStatus,
          shippingTracker: dShippingTracker || undefined,
          recipient: dRecipient || undefined,
          notes: dNotes || undefined,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add the drive. Try again."),
        );
      }
      const newDrive: MediaDrive = await res.json();
      setDrives((prev) => [...prev, newDrive]);
      setShowDriveForm(false);
      resetDriveForm();
    } catch (error) {
      // The form stays open with the typed values in it, so the DIT can submit
      // again without retyping the label, format, and capacity.
      toast.error(
        displayErrorMessage(error, "Could not add the drive. Try again."),
      );
    } finally {
      setDSaving(false);
    }
  }, [projectId, dLabel, dFormat, dCapacity, dCameraSource, dShootDay, dBackupStatus, dShippingTracker, dRecipient, dNotes, resetDriveForm]);

  const startEditDrive = useCallback((drive: MediaDrive) => {
    setEditingDriveId(drive.id);
    setDLabel(drive.label);
    setDFormat(drive.format);
    setDCapacity(drive.capacity);
    setDCameraSource(drive.cameraSource);
    setDShootDay(drive.shootDay ?? "");
    setDBackupStatus(drive.backupStatus);
    setDShippingTracker(drive.shippingTracker ?? "");
    setDRecipient(drive.recipient ?? "");
    setDNotes(drive.notes ?? "");
  }, []);

  const handleUpdateDrive = useCallback(async () => {
    if (!editingDriveId || !dLabel.trim()) return;
    setDSaving(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/media/drives/${editingDriveId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            label: dLabel,
            format: dFormat,
            capacity: dCapacity,
            cameraSource: dCameraSource,
            shootDay: dShootDay || null,
            backupStatus: dBackupStatus,
            shippingTracker: dShippingTracker || null,
            recipient: dRecipient || null,
            notes: dNotes || null,
          }),
        }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save the drive. Try again."),
        );
      }
      const updated: MediaDrive = await res.json();
      setDrives((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      resetDriveForm();
    } catch (error) {
      // The edit form stays open with the entered values. Backup status is the
      // field that matters here: a producer who believes a drive was marked
      // Mirrored when it was not can wipe the card it came from.
      toast.error(
        displayErrorMessage(error, "Could not save the drive. Try again."),
      );
    } finally {
      setDSaving(false);
    }
  }, [projectId, editingDriveId, dLabel, dFormat, dCapacity, dCameraSource, dShootDay, dBackupStatus, dShippingTracker, dRecipient, dNotes, resetDriveForm]);

  const handleDeleteDrive = useCallback(
    async (driveId: string) => {
      if (
        !(await confirm({
          message:
            "Delete this media drive record? Camera reports referencing it will lose the link.",
          destructive: true,
          confirmLabel: "Delete drive",
        }))
      ) {
        return;
      }
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/media/drives/${driveId}`,
          { method: "DELETE", credentials: "include" }
        );
        // A rejected delete used to leave the row on screen with nothing said,
        // which reads as a mis-click rather than as a refusal.
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "Could not delete the drive. Try again."),
          );
        }
        setDrives((prev) => prev.filter((d) => d.id !== driveId));
        if (editingDriveId === driveId) resetDriveForm();
      } catch (error) {
        toast.error(
          displayErrorMessage(error, "Could not delete the drive. Try again."),
        );
      }
    },
    [projectId, editingDriveId, resetDriveForm, confirm]
  );

  // ── Deliverable handlers ──

  const handleCreateDeliverable = useCallback(async () => {
    if (!delTitle.trim()) return;
    setDelSaving(true);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/deliverables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: delTitle,
          format: delFormat || undefined,
          duration: delDuration || undefined,
          platform: delPlatform || undefined,
          status: delStatus,
          dueDate: delDueDate || undefined,
          notes: delNotes || undefined,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add the deliverable. Try again."),
        );
      }
      const newDel: Deliverable = await res.json();
      setDeliverables((prev) => [...prev, newDel]);
      setShowDelForm(false);
      setDelTitle("");
      setDelFormat("");
      setDelDuration("");
      setDelPlatform("");
      setDelStatus("NOT_STARTED");
      setDelDueDate("");
      setDelNotes("");
    } catch (error) {
      // The form stays open with the typed values in it, so the producer can
      // submit again without retyping.
      toast.error(
        displayErrorMessage(error, "Could not add the deliverable. Try again."),
      );
    } finally {
      setDelSaving(false);
    }
  }, [projectId, delTitle, delFormat, delDuration, delPlatform, delStatus, delDueDate, delNotes]);

  // Expanding a deliverable that failed to load used to render nothing at all
  // inside the open row: no specs, no review history, no reason. Pulled out of
  // the expand toggle so the notice can re-run exactly this request.
  const loadDeliverableDetail = useCallback(
    async (delId: string) => {
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/deliverables/${delId}`,
          { credentials: "include" }
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "This deliverable could not be loaded."),
          );
        }
        const detail: Deliverable = await res.json();
        setExpandedDelDetail(detail);
        setEditDelTitle(detail.title);
        setEditDelDescription(detail.description ?? "");
        setEditDelFormat(detail.format ?? "");
        setEditDelDuration(detail.duration ?? "");
        setEditDelPlatform(detail.platform ?? "");
        setEditDelStatus(detail.status);
        setEditDelDueDate(detail.dueDate ? detail.dueDate.split("T")[0] : "");
        setEditDelNotes(detail.notes ?? "");
        setEditDelSpecs(detail.deliverySpecs ? JSON.stringify(detail.deliverySpecs, null, 2) : "");
      } catch (error) {
        setExpandedDelDetail(null);
        setDetailError(loadFailureMessage(error, "this deliverable"));
      } finally {
        setLoadingDetail(false);
      }
    },
    [projectId]
  );

  const handleExpandDeliverable = useCallback(
    async (delId: string) => {
      if (expandedDelId === delId) {
        setExpandedDelId(null);
        setExpandedDelDetail(null);
        setDetailError(null);
        return;
      }
      setExpandedDelId(delId);
      await loadDeliverableDetail(delId);
    },
    [expandedDelId, loadDeliverableDetail]
  );

  const handleSaveDeliverable = useCallback(async () => {
    if (!expandedDelId || !editDelTitle.trim()) return;
    setEditDelSaving(true);
    try {
      let specs = null;
      if (editDelSpecs.trim()) {
        try {
          specs = JSON.parse(editDelSpecs);
        } catch {
          // Saving null here would erase the specs already on file, so stop
          // and say so instead.
          throw new ApiMessageError(
            "Delivery specs are not in the format shown in the box. Nothing was saved.",
          );
        }
      }
      const res = await fetch(
        `/api/production/projects/${projectId}/deliverables/${expandedDelId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: editDelTitle,
            description: editDelDescription || null,
            format: editDelFormat || null,
            duration: editDelDuration || null,
            platform: editDelPlatform || null,
            status: editDelStatus,
            dueDate: editDelDueDate || null,
            notes: editDelNotes || null,
            deliverySpecs: specs,
          }),
        }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save the deliverable. Try again."),
        );
      }
      const updated: Deliverable = await res.json();
      setExpandedDelDetail(updated);
      setDeliverables((prev) =>
        prev.map((d) =>
          d.id === updated.id
            ? { ...d, title: updated.title, format: updated.format, duration: updated.duration, platform: updated.platform, status: updated.status, dueDate: updated.dueDate, notes: updated.notes }
            : d
        )
      );
    } catch (error) {
      // The edit fields keep what was entered, so the producer can save again.
      // Status is the field a client acts on, so a failed save that looked
      // like a landed one would send a deliverable to review that is not ready.
      toast.error(
        displayErrorMessage(error, "Could not save the deliverable. Try again."),
      );
    } finally {
      setEditDelSaving(false);
    }
  }, [projectId, expandedDelId, editDelTitle, editDelDescription, editDelFormat, editDelDuration, editDelPlatform, editDelStatus, editDelDueDate, editDelNotes, editDelSpecs]);

  const handleDeleteDeliverable = useCallback(
    async (delId: string) => {
      if (
        !(await confirm({
          message:
            "Delete this deliverable? Its cuts and review notes will be removed.",
          destructive: true,
          confirmLabel: "Delete deliverable",
        }))
      ) {
        return;
      }
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/deliverables/${delId}`,
          { method: "DELETE", credentials: "include" }
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "Could not delete the deliverable. Try again."),
          );
        }
        setDeliverables((prev) => prev.filter((d) => d.id !== delId));
        if (expandedDelId === delId) {
          setExpandedDelId(null);
          setExpandedDelDetail(null);
          setDetailError(null);
        }
      } catch (error) {
        toast.error(
          displayErrorMessage(error, "Could not delete the deliverable. Try again."),
        );
      }
    },
    [projectId, expandedDelId, confirm]
  );

  // ── Shared styles ──

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  // ── Render ──

  // The tab's one Add door. Each row opens the same inline form its card
  // header used to, then brings that card into view.
  const openAddForm = (which: "drive" | "deliverable") => {
    setAddSheetOpen(false);
    if (which === "drive") {
      resetDriveForm();
      setShowDriveForm(true);
    } else {
      setShowDelForm(true);
    }
    document
      .getElementById(which === "drive" ? "project-media-drives" : DELIVERABLE_ENTRY_ANCHOR_ID)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-8">
      <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Add to media"
        description="Pick what you are adding."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="Deliverable"
            detail="A finished asset the client is owed: a hero cut, a cutdown, a stills set."
            action={
              <button type="button" onClick={() => openAddForm("deliverable")} className={sheetPrimaryClasses}>
                Add deliverable
              </button>
            }
          />
          <SourceRow
            name="Media drive"
            detail="A drive holding this job's footage, with its backup status."
            action={
              <button type="button" onClick={() => openAddForm("drive")} className={sheetActionClasses}>
                Add drive
              </button>
            }
          />
        </ul>
      </DialogShell>
      {/* ═══ DELIVERABLES ═══ */}
      <div id={DELIVERABLE_ENTRY_ANCHOR_ID} className="dashboard-card scroll-mt-40">
        <div className="dashboard-card-header">
          <div className="flex items-center gap-3">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Deliverables
            </h2>
            {!deliverablesError && (
              <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
                {deliverables.length}
              </span>
            )}
          </div>
          {showDelForm ? (
            <button
              type="button"
              onClick={() => setShowDelForm(false)}
              className="border border-card-border text-muted text-xs uppercase tracking-widest px-3 py-2 hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          ) : null}
        </div>
        <div className="dashboard-card-body space-y-3">
          {/* State and ownership before anything else: who this list is
              waiting on, right now, before the form or the notes reference. */}
          {!deliverablesError && deliverables.length > 0 && (() => {
            const summary = summarizeDeliverables(deliverables);
            const parts = [
              <span key="ours"><span className="text-white">{summary.ours}</span> waiting on us</span>,
              <span key="client"><span className="text-white">{summary.client}</span> waiting on client</span>,
            ];
            if (summary.overdue > 0) {
              parts.push(
                <span key="overdue" className="text-red-400">{summary.overdue} overdue</span>
              );
            }
            if (summary.nextDue) {
              parts.push(<span key="next">next due {formatDate(summary.nextDue)}</span>);
            }
            return (
              <p className="text-xs text-muted">
                {parts.map((part, index) => (
                  <span key={index}>
                    {index > 0 && " · "}
                    {part}
                  </span>
                ))}
              </p>
            );
          })()}

          {/* What the producer typed on Overview, carried across as reference so
              they are not retyping a spec from memory into the form below. */}
          {showDelForm && noteLines.length > 0 && (
            <div className="border border-card-border bg-black/20 p-4">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                From the project notes
              </p>
              <ul className="mt-2 space-y-1">
                {noteLines.map((line, index) => (
                  <li key={`${index}-${line}`} className="text-sm text-chrome">
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                Reference only. Add one deliverable per row below.
              </p>
            </div>
          )}

          {/* Add Deliverable Form */}
          {showDelForm && (
            <div className="border border-card-border bg-black/40 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="media-tab-title" className={labelClasses}>Title</label>
                  <input id="media-tab-title"
                    type="text"
                    value={delTitle}
                    onChange={(e) => setDelTitle(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. Hero Video :60"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-format-3" className={labelClasses}>Format</label>
                  <input id="media-tab-format-3"
                    type="text"
                    value={delFormat}
                    onChange={(e) => setDelFormat(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. H.264, ProRes 422"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-duration" className={labelClasses}>Duration</label>
                  <input id="media-tab-duration"
                    type="text"
                    value={delDuration}
                    onChange={(e) => setDelDuration(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. :60, 2:30"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="media-tab-platform" className={labelClasses}>Platform</label>
                  <input id="media-tab-platform"
                    type="text"
                    value={delPlatform}
                    onChange={(e) => setDelPlatform(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. YouTube, Instagram, Broadcast"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-status" className={labelClasses}>Status</label>
                  <select id="media-tab-status"
                    value={delStatus}
                    onChange={(e) => setDelStatus(e.target.value)}
                    className={selectClasses}
                  >
                    {DELIVERABLE_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="media-tab-due-date" className={labelClasses}>Due Date</label>
                  <input id="media-tab-due-date"
                    type="date"
                    value={delDueDate}
                    onChange={(e) => setDelDueDate(e.target.value)}
                    className={inputClasses}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="media-tab-notes-3" className={labelClasses}>Notes</label>
                <textarea id="media-tab-notes-3"
                  value={delNotes}
                  onChange={(e) => setDelNotes(e.target.value)}
                  rows={2}
                  className={`${inputClasses} resize-y`}
                  placeholder="Delivery notes, specs, etc."
                />
              </div>
              <button
                onClick={handleCreateDeliverable}
                disabled={delSaving || !delTitle.trim()}
                className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              >
                {delSaving ? "Saving..." : "Add Deliverable"}
              </button>
            </div>
          )}

          {/* Deliverable List */}
          {loadingDeliverables ? (
            <p className="text-muted text-sm">Loading...</p>
          ) : deliverablesError ? (
            <LoadFailureNotice
              what="deliverables"
              detail={deliverablesError}
              onRetry={() => void loadDeliverables()}
            />
          ) : deliverables.length === 0 ? (
            <p className="text-muted text-sm">
              No deliverables yet. Click &quot;Add Deliverable&quot; to start
              tracking project outputs.
            </p>
          ) : (
            <div className="space-y-2">
              {deliverables.map((del) => {
                const dConfig = deliverableConfig(del.status);
                const isExpanded = expandedDelId === del.id;
                const attention = deriveDeliverableAttention({
                  status: del.status,
                  dueDate: del.dueDate,
                  review: del.review,
                });
                const overdue = attention.kind === "overdue";
                const attentionColor =
                  attention.kind === "ours"
                    ? "#7e2f2f"
                    : attention.kind === "client"
                      ? "#8a6228"
                      : attention.kind === "done"
                        ? "#3b654d"
                        : null;
                const attentionIsRed = attention.kind === "overdue";
                const attentionIsMuted = attention.kind === "idle";
                const detailLine = [del.format, del.duration, del.platform].filter(Boolean).join(" · ");

                return (
                  <div key={del.id} className="border border-card-border bg-black/40">
                    {/* Row */}
                    <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 p-4">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/app/production/projects/${projectId}/review/${del.id}`}
                          className="text-sm font-bold text-white hover:underline"
                        >
                          {del.title}
                        </Link>
                        <div className="mt-1 flex items-center gap-2">
                          <span
                            className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                              attentionIsRed ? "bg-red-400" : attentionIsMuted ? "bg-muted" : ""
                            }`}
                            style={attentionColor ? { backgroundColor: attentionColor } : undefined}
                          />
                          <span
                            className={`text-xs ${attentionIsRed ? "text-red-400" : attentionIsMuted ? "text-muted" : ""}`}
                            style={attentionColor ? { color: attentionColor } : undefined}
                          >
                            {attention.headline}
                          </span>
                        </div>
                        {detailLine && (
                          <p className="mt-1 text-xs text-muted">{detailLine}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
                        <span
                          className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
                          style={{
                            backgroundColor: `${dConfig.color}20`,
                            color: dConfig.color,
                          }}
                        >
                          {dConfig.label}
                        </span>
                        {del.dueDate && (
                          <span className={`text-[10px] ${overdue ? "text-red-400 font-bold" : "text-muted"}`}>
                            {formatDate(del.dueDate)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleExpandDeliverable(del.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex min-h-11 items-center gap-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted hover:text-white transition-colors"
                        >
                          Edit details
                          <svg
                            className={`w-4 h-4 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {/* Expanded Detail */}
                    {isExpanded && (
                      <div className="border-t border-card-border p-4 space-y-6">
                        {loadingDetail ? (
                          <p className="text-muted text-sm">Loading details...</p>
                        ) : expandedDelDetail ? (
                          <>
                            {/* Edit Fields */}
                            <div className="space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                <div>
                                  <label htmlFor="media-tab-title-2" className={labelClasses}>Title</label>
                                  <input id="media-tab-title-2"
                                    type="text"
                                    value={editDelTitle}
                                    onChange={(e) => setEditDelTitle(e.target.value)}
                                    className={inputClasses}
                                  />
                                </div>
                                <div>
                                  <label htmlFor="media-tab-format-4" className={labelClasses}>Format</label>
                                  <input id="media-tab-format-4"
                                    type="text"
                                    value={editDelFormat}
                                    onChange={(e) => setEditDelFormat(e.target.value)}
                                    className={inputClasses}
                                  />
                                </div>
                                <div>
                                  <label htmlFor="media-tab-duration-2" className={labelClasses}>Duration</label>
                                  <input id="media-tab-duration-2"
                                    type="text"
                                    value={editDelDuration}
                                    onChange={(e) => setEditDelDuration(e.target.value)}
                                    className={inputClasses}
                                  />
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                <div>
                                  <label htmlFor="media-tab-platform-2" className={labelClasses}>Platform</label>
                                  <input id="media-tab-platform-2"
                                    type="text"
                                    value={editDelPlatform}
                                    onChange={(e) => setEditDelPlatform(e.target.value)}
                                    className={inputClasses}
                                  />
                                </div>
                                <div>
                                  <label htmlFor="media-tab-status-2" className={labelClasses}>Status</label>
                                  <select id="media-tab-status-2"
                                    value={editDelStatus}
                                    onChange={(e) => setEditDelStatus(e.target.value)}
                                    className={selectClasses}
                                  >
                                    {DELIVERABLE_STATUSES.map((s) => (
                                      <option key={s.value} value={s.value}>{s.label}</option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label htmlFor="media-tab-due-date-2" className={labelClasses}>Due Date</label>
                                  <input id="media-tab-due-date-2"
                                    type="date"
                                    value={editDelDueDate}
                                    onChange={(e) => setEditDelDueDate(e.target.value)}
                                    className={inputClasses}
                                  />
                                </div>
                              </div>
                              <div>
                                <label htmlFor="media-tab-description" className={labelClasses}>Description</label>
                                <textarea id="media-tab-description"
                                  value={editDelDescription}
                                  onChange={(e) => setEditDelDescription(e.target.value)}
                                  rows={3}
                                  className={`${inputClasses} resize-y`}
                                  placeholder="Detailed description of this deliverable..."
                                />
                              </div>
                              <div>
                                <label htmlFor="media-tab-delivery-specs-json" className={labelClasses}>Delivery specs</label>
                                <textarea id="media-tab-delivery-specs-json"
                                  value={editDelSpecs}
                                  onChange={(e) => setEditDelSpecs(e.target.value)}
                                  rows={3}
                                  className={`${inputClasses} resize-y font-mono text-xs`}
                                  placeholder='{"resolution": "3840x2160", "codec": "H.264", "bitrate": "50Mbps"}'
                                />
                              </div>
                              <div>
                                <label htmlFor="media-tab-notes-4" className={labelClasses}>Notes</label>
                                <textarea id="media-tab-notes-4"
                                  value={editDelNotes}
                                  onChange={(e) => setEditDelNotes(e.target.value)}
                                  rows={2}
                                  className={`${inputClasses} resize-y`}
                                  placeholder="Additional notes..."
                                />
                              </div>
                              <div className="flex gap-2">
                                <button
                                  onClick={handleSaveDeliverable}
                                  disabled={editDelSaving || !editDelTitle.trim()}
                                  className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                                >
                                  {editDelSaving ? "Saving..." : "Save Changes"}
                                </button>
                                <button
                                  onClick={() => handleDeleteDeliverable(del.id)}
                                  className="text-red-400/60 hover:text-red-400 text-xs uppercase tracking-widest px-4 py-2 transition-colors font-[family-name:var(--font-heading)]"
                                >
                                  Delete Deliverable
                                </button>
                              </div>
                            </div>
                          </>
                        ) : detailError ? (
                          <LoadFailureNotice
                            what="this deliverable"
                            detail={detailError}
                            onRetry={() => void loadDeliverableDetail(del.id)}
                            retrying={loadingDetail}
                          />
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ═══ MEDIA DRIVES ═══ */}
      <div id="project-media-drives" className="dashboard-card scroll-mt-40">
        <div className="dashboard-card-header">
          <div className="flex items-center gap-3">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Media Drives
            </h2>
            {/* A count is a claim about what is on the project. Withheld when
                the list did not load, because "0" would be a false one. */}
            {!drivesError && (
              <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
                {drives.length}
              </span>
            )}
          </div>
          {showDriveForm ? (
            <button
              type="button"
              onClick={() => {
                resetDriveForm();
                setShowDriveForm(false);
              }}
              className="border border-card-border text-muted text-xs uppercase tracking-widest px-3 py-2 hover:text-white hover:border-steel transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          ) : null}
        </div>
        <div className="dashboard-card-body space-y-3">
          {/* Add Drive Form */}
          {showDriveForm && (
            <div className="border border-card-border bg-black/40 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="media-tab-label" className={labelClasses}>Label</label>
                  <input id="media-tab-label"
                    type="text"
                    value={dLabel}
                    onChange={(e) => setDLabel(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. DRIVE_A01"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-format" className={labelClasses}>Format</label>
                  <input id="media-tab-format"
                    type="text"
                    value={dFormat}
                    onChange={(e) => setDFormat(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. CFexpress Type B"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-capacity" className={labelClasses}>Capacity</label>
                  <input id="media-tab-capacity"
                    type="text"
                    value={dCapacity}
                    onChange={(e) => setDCapacity(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. 512GB"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-camera-source" className={labelClasses}>Camera Source</label>
                  <select id="media-tab-camera-source"
                    value={dCameraSource}
                    onChange={(e) => setDCameraSource(e.target.value)}
                    className={selectClasses}
                  >
                    {CAMERA_SOURCES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="media-tab-shoot-day" className={labelClasses}>Shoot Day</label>
                  <input id="media-tab-shoot-day"
                    type="text"
                    value={dShootDay}
                    onChange={(e) => setDShootDay(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. Day 1"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-backup-status" className={labelClasses}>Backup Status</label>
                  <select id="media-tab-backup-status"
                    value={dBackupStatus}
                    onChange={(e) => setDBackupStatus(e.target.value)}
                    className={selectClasses}
                  >
                    {BACKUP_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="media-tab-shipping-tracker" className={labelClasses}>Shipping Tracker</label>
                  <input id="media-tab-shipping-tracker"
                    type="text"
                    value={dShippingTracker}
                    onChange={(e) => setDShippingTracker(e.target.value)}
                    className={inputClasses}
                    placeholder="Tracking # or URL"
                  />
                </div>
                <div>
                  <label htmlFor="media-tab-recipient" className={labelClasses}>Recipient</label>
                  <input id="media-tab-recipient"
                    type="text"
                    value={dRecipient}
                    onChange={(e) => setDRecipient(e.target.value)}
                    className={inputClasses}
                    placeholder="Editor name or studio"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="media-tab-notes" className={labelClasses}>Notes</label>
                <textarea id="media-tab-notes"
                  value={dNotes}
                  onChange={(e) => setDNotes(e.target.value)}
                  rows={2}
                  className={`${inputClasses} resize-y`}
                  placeholder="Additional notes..."
                />
              </div>
              <button
                onClick={handleCreateDrive}
                disabled={dSaving || !dLabel.trim() || !dFormat.trim() || !dCapacity.trim()}
                className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              >
                {dSaving ? "Saving..." : "Add Drive"}
              </button>
            </div>
          )}

          {/* Drive List */}
          {loadingDrives ? (
            <p className="text-muted text-sm">Loading...</p>
          ) : drivesError ? (
            <LoadFailureNotice
              what="media drives"
              detail={drivesError}
              onRetry={() => void loadDrives()}
            />
          ) : drives.length === 0 ? (
            <p className="text-muted text-sm">
              No media drives tracked yet. Click &quot;Add Drive&quot; to start
              tracking footage.
            </p>
          ) : (
            <div className="space-y-2">
              {drives.map((drive) => {
                const bConfig = backupConfig(drive.backupStatus);
                const isEditing = editingDriveId === drive.id;

                if (isEditing) {
                  return (
                    <div key={drive.id} className="border border-steel/50 bg-black/40 p-4 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label htmlFor="media-tab-label-2" className={labelClasses}>Label</label>
                          <input id="media-tab-label-2" type="text" value={dLabel} onChange={(e) => setDLabel(e.target.value)} className={inputClasses} />
                        </div>
                        <div>
                          <label htmlFor="media-tab-format-2" className={labelClasses}>Format</label>
                          <input id="media-tab-format-2" type="text" value={dFormat} onChange={(e) => setDFormat(e.target.value)} className={inputClasses} />
                        </div>
                        <div>
                          <label htmlFor="media-tab-capacity-2" className={labelClasses}>Capacity</label>
                          <input id="media-tab-capacity-2" type="text" value={dCapacity} onChange={(e) => setDCapacity(e.target.value)} className={inputClasses} />
                        </div>
                        <div>
                          <label htmlFor="media-tab-camera-source-2" className={labelClasses}>Camera Source</label>
                          <select id="media-tab-camera-source-2" value={dCameraSource} onChange={(e) => setDCameraSource(e.target.value)} className={selectClasses}>
                            {CAMERA_SOURCES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label htmlFor="media-tab-shoot-day-2" className={labelClasses}>Shoot Day</label>
                          <input id="media-tab-shoot-day-2" type="text" value={dShootDay} onChange={(e) => setDShootDay(e.target.value)} className={inputClasses} />
                        </div>
                        <div>
                          <label htmlFor="media-tab-backup-status-2" className={labelClasses}>Backup Status</label>
                          <select id="media-tab-backup-status-2" value={dBackupStatus} onChange={(e) => setDBackupStatus(e.target.value)} className={selectClasses}>
                            {BACKUP_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>{s.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="media-tab-shipping-tracker-2" className={labelClasses}>Shipping Tracker</label>
                          <input id="media-tab-shipping-tracker-2" type="text" value={dShippingTracker} onChange={(e) => setDShippingTracker(e.target.value)} className={inputClasses} />
                        </div>
                        <div>
                          <label htmlFor="media-tab-recipient-2" className={labelClasses}>Recipient</label>
                          <input id="media-tab-recipient-2" type="text" value={dRecipient} onChange={(e) => setDRecipient(e.target.value)} className={inputClasses} />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="media-tab-notes-2" className={labelClasses}>Notes</label>
                        <textarea id="media-tab-notes-2" value={dNotes} onChange={(e) => setDNotes(e.target.value)} rows={2} className={`${inputClasses} resize-y`} />
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={handleUpdateDrive}
                          disabled={dSaving || !dLabel.trim()}
                          className="bg-white text-black text-xs uppercase tracking-widest px-6 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                        >
                          {dSaving ? "Saving..." : "Save"}
                        </button>
                        <button
                          onClick={resetDriveForm}
                          className="text-muted text-xs uppercase tracking-widest px-4 py-2 hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={drive.id}
                    className="border border-card-border bg-black/40 p-4 flex flex-col sm:flex-row sm:items-center gap-3 group"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-sm font-bold text-white">{drive.label}</span>
                        <span className="text-xs text-muted">{drive.format}</span>
                        <span className="text-xs text-muted">{drive.capacity}</span>
                        <span className="text-xs text-chrome">{drive.cameraSource}</span>
                        {drive.shootDay && (
                          <span className="text-xs text-muted">{drive.shootDay}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
                          style={{
                            backgroundColor: `${bConfig.color}20`,
                            color: bConfig.color,
                          }}
                        >
                          {drive.backupStatus === "RECEIVED" && (
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                          {bConfig.label}
                        </span>
                        {drive.shippingTracker && (
                          <span className="text-[10px] text-muted">
                            {isUrlLike(drive.shippingTracker) ? (
                              <a
                                href={drive.shippingTracker.startsWith("www.") ? `https://${drive.shippingTracker}` : drive.shippingTracker}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-steel hover:text-white transition-colors underline"
                              >
                                {drive.shippingTracker}
                              </a>
                            ) : (
                              drive.shippingTracker
                            )}
                          </span>
                        )}
                        {drive.recipient && (
                          <span className="text-[10px] text-muted">
                            To: {drive.recipient}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => startEditDrive(drive)}
                        className="text-muted hover:text-steel text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] opacity-0 group-hover:opacity-100"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteDrive(drive.id)}
                        className="text-red-400/40 hover:text-red-400 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] opacity-0 group-hover:opacity-100"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      {ConfirmDialogEl}
    </div>
  );
}
