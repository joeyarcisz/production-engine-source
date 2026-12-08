"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

import type { ScriptStatus } from "@prisma/client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow as AddSheetRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import FileUpload from "@/components/admin/FileUpload";
import LocalResourceLink from "@/components/admin/LocalResourceLink";
import { EmptyState } from "@/components/app/EmptyState";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { formatAdminDate } from "@/lib/dates";
import {
  REFERENCE_CATEGORIES,
  REFERENCE_CATEGORY_LABELS,
  referenceCategoryLabel,
  type ProjectDetail,
  type ReferenceCategory,
} from "@/lib/production-types";
import { FILE_UPLOAD_ACCEPT, MAX_FILE_SIZE_MB } from "@/lib/portal-types";
import { toast } from "sonner";

interface TreatmentFile {
  id: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileSize: number;
  createdAt: string;
}

interface Treatment {
  id: string;
  version: number;
  title: string;
  status: string;
  content: string | null;
  revisionNotes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  files: TreatmentFile[];
  _count?: { slides: number };
}

interface ReferenceItem {
  id: string;
  title: string;
  category: string;
  description: string | null;
  sourceAttribution: string | null;
  fileUrl: string | null;
  externalUrl: string | null;
  fileType: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

// The real script lives in the Script model (the /script page), NOT in the
// SCRIPT-category reference attachments. The Creative tab used to read
// scriptRefs for readiness, so a full production script could exist and this
// dashboard still reported "Script Missing". This mirrors the actual model.
interface ScriptSummary {
  id: string;
  version: number;
  title: string;
  status: string;
  pageCount: number | null;
  runtimeSeconds: number | null;
  updatedAt: string;
}

const SCRIPT_STATUS_LABELS: Record<ScriptStatus, string> = {
  RAW_INTAKE: "Draft",
  INTERNAL_DRAFT: "Draft",
  CLIENT_REVIEW: "Client review",
  LOCKED: "Locked",
  PRODUCTION_SCRIPT: "Production script",
  ON_SET_REVISION: "On-set revision",
  POST_REVISION: "Post revision",
  FINAL_ARCHIVE: "Final",
};

function scriptStatusLabel(status: string): string {
  return SCRIPT_STATUS_LABELS[status as ScriptStatus] ?? "Draft";
}

interface ShotListSummary {
  id: string;
  projectId: string;
  title: string;
  sceneNumber: string | null;
  description: string | null;
  scheduleDayId: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { shots: number };
}

interface CreativeShot {
  id: string;
  shotNumber: string;
  description: string;
  imageUrl: string | null;
  equipment: string | null;
  lighting: string | null;
  locationId: string | null;
  estimatedDuration: number | null;
}

interface ShotListDetail extends ShotListSummary {
  shots: CreativeShot[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isShotListSummary(
  value: unknown,
  projectId: string,
): value is ShotListSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    Boolean(value.id) &&
    value.projectId === projectId &&
    typeof value.title === "string" &&
    isNullableText(value.scheduleDayId) &&
    (value._count === undefined ||
      (isRecord(value._count) &&
        Number.isSafeInteger(value._count.shots) &&
        Number(value._count.shots) >= 0))
  );
}

function isShotListDetail(
  value: unknown,
  listId: string,
  projectId: string,
): value is ShotListDetail {
  return (
    isShotListSummary(value, projectId) &&
    value.id === listId &&
    "shots" in value &&
    Array.isArray(value.shots) &&
    value.shots.every(
      (shot: unknown) =>
        isRecord(shot) &&
        typeof shot.id === "string" &&
        Boolean(shot.id) &&
        typeof shot.shotNumber === "string" &&
        typeof shot.description === "string" &&
        isNullableText(shot.imageUrl) &&
        isNullableText(shot.equipment) &&
        isNullableText(shot.lighting) &&
        isNullableText(shot.locationId),
    )
  );
}

// Validate the fields this view actually consumes before deriving readiness.
// An invalid success body is a failed read, never an empty creative workspace.
function isTreatment(value: unknown): value is Treatment {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.status === "string" &&
    Number.isSafeInteger(value.version) &&
    typeof value.updatedAt === "string" &&
    isNullableText(value.revisionNotes) &&
    (value._count === undefined ||
      (isRecord(value._count) &&
        Number.isSafeInteger(value._count.slides) &&
        Number(value._count.slides) >= 0))
  );
}

function isReference(value: unknown): value is ReferenceItem {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.category === "string" &&
    isNullableText(value.description) &&
    isNullableText(value.sourceAttribution) &&
    isNullableText(value.fileUrl) &&
    isNullableText(value.externalUrl) &&
    isNullableText(value.fileType)
  );
}

function isScript(value: unknown): value is ScriptSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.status === "string" &&
    Number.isSafeInteger(value.version) &&
    typeof value.updatedAt === "string" &&
    (value.pageCount === null || Number.isSafeInteger(value.pageCount))
  );
}

type CreativeProject = Pick<
  ProjectDetail,
  | "id"
  | "description"
  | "phase"
  | "deliverableNotes"
  | "scheduleDays"
  | "projectEquipment"
>;

type ActiveForm = "reference" | null;
type DetailKind =
  | "script"
  | "storyboard"
  | "references"
  | "moodboards"
  | "shot_list"
  | "notes"
  | "client_feedback";

const TREATMENT_STATUSES = [
  { value: "DRAFT", label: "Draft", color: "#8b8b8b" },
  { value: "SUBMITTED", label: "Client review", color: "#8fb9ff" },
  { value: "REVISION_REQUESTED", label: "Needs revision", color: "#e0b76b" },
  { value: "APPROVED", label: "Approved", color: "#9dd6ba" },
  { value: "SUPERSEDED", label: "Locked", color: "#666666" },
];

const DETAIL_TITLES: Record<DetailKind, string> = {
  script: "Script",
  storyboard: "Storyboard",
  references: "Visual References",
  moodboards: "Moodboards",
  shot_list: "Shot List",
  notes: "Creative Notes",
  client_feedback: "Client Feedback",
};

/**
 * What an empty panel in this drawer should say. Every one of these lists is
 * filled from the same place, + Add at the top of the tab, and the
 * drawer never showed that, so an empty panel here was a dead end. The four
 * kinds that share the generic panel each get their own line because "what
 * belongs here" is different for a script than for a client note.
 */
const DETAIL_EMPTY_DETAIL: Record<DetailKind, string> = {
  script:
    "Scripts are attached from + Add, under Add script, either as an uploaded file or a link to where the script actually lives. The version and page count on the Creative Source Checklist are read off the newest one.",
  storyboard:
    "Boards are attached from + Add, under Add storyboard. A frame can also come from a shot on a shot list that has an image on it.",
  references:
    "Image and link references are attached from + Add, under Add reference. Anything with an image file also shows in the Visual Reference Strip on the tab behind this drawer.",
  moodboards:
    "Moodboards are attached from + Add, under Add moodboard. They carry the lighting, art, wardrobe and camera direction the departments work from.",
  shot_list: "Shot lists are created on the Shot Lists tab.",
  notes:
    "Creative notes are added from the Add action on the Creative Notes row of the Creative Source Checklist. Revision notes written on a treatment count as notes too, which is why this panel can open with the list below still empty.",
  client_feedback:
    "Client feedback is logged from + Add, under Add client feedback. A treatment the client sent back with Needs revision also reads into this panel, so it can open with nothing in the list below.",
};

function statusConfig(status: string) {
  return (
    TREATMENT_STATUSES.find((s) => s.value === status) ?? TREATMENT_STATUSES[0]
  );
}

function formatDate(iso?: string | null) {
  return iso
    ? formatAdminDate(iso, { month: "short", day: "numeric" })
    : "Not updated";
}

function plural(count: number, singular: string, pluralLabel = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralLabel}`;
}

function isImageType(fileType: string | null) {
  return Boolean(fileType?.startsWith("image/"));
}

function compactStatus(status: string) {
  return statusConfig(status).label;
}

function statusTextClass(status: string) {
  const normalized = status.toLowerCase();
  if (normalized === "missing") return "text-muted";
  if (normalized === "needs revision" || normalized === "incomplete")
    return "text-amber-100";
  if (
    normalized === "approved" ||
    normalized === "locked" ||
    normalized === "clear"
  )
    return "text-emerald-100";
  return "text-chrome";
}

function ReadinessStatus({ label }: { label: string }) {
  return (
    <span className={`whitespace-nowrap ${statusTextClass(label)}`}>
      {label.toLowerCase()}
    </span>
  );
}

function ResourceLink({ item }: { item: ReferenceItem | TreatmentFile }) {
  const href =
    "externalUrl" in item ? (item.externalUrl ?? item.fileUrl) : item.fileUrl;
  if (!href) return <span className="text-muted">No link</span>;
  return (
    <LocalResourceLink
      href={href}
      target="_self"
      className="text-steel transition-colors hover:text-white"
    >
      Open
    </LocalResourceLink>
  );
}

function DetailLine({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 border-b border-card-border/50 py-3 text-sm sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </div>
      <div className="min-w-0 text-chrome">{value}</div>
    </div>
  );
}

function SourceRow({
  name,
  status,
  meta,
  actionLabel,
  onAction,
  href,
}: {
  name: string;
  status: string;
  meta: string;
  actionLabel: string;
  onAction?: () => void;
  href?: string;
}) {
  const actionClass =
    "shrink-0 text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]";

  return (
    <div className="grid gap-3 border-b border-card-border/55 py-3 md:grid-cols-[minmax(0,1fr)_120px] md:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-sm font-medium text-white">{name}</h3>
          <span
            className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${statusTextClass(status)}`}
          >
            {status}
          </span>
        </div>
        <p className="mt-1 truncate text-xs text-muted">{meta}</p>
      </div>
      <div className="md:text-right">
        {href ? (
          <Link href={href} className={actionClass}>
            {actionLabel}
          </Link>
        ) : (
          <button type="button" onClick={onAction} className={actionClass}>
            {actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}

// EmptyLine used to be the local one-line "nothing here" div. Every one of its
// four call sites now renders EmptyState, which says what belongs there and
// where it comes from, so the wrapper is gone rather than left as a second way
// to write a bare empty state in this file.

export interface CreativeTabProps {
  projectId: string;
  project: CreativeProject;
  onNorthStarSaved?: (value: string | null) => void;
}

export default function CreativeTab({
  projectId,
  project,
  onNorthStarSaved,
}: CreativeTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [references, setReferences] = useState<ReferenceItem[]>([]);
  const [scripts, setScripts] = useState<ScriptSummary[]>([]);
  const [shotLists, setShotLists] = useState<ShotListSummary[]>([]);
  const [shotListDetails, setShotListDetails] = useState<ShotListDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [shotDetailError, setShotDetailError] = useState<string | null>(null);
  const loadScopeRef = useRef<{ projectId: string; inFlight: boolean } | null>(
    null,
  );

  const [detailKind, setDetailKind] = useState<DetailKind | null>(null);
  const [activeForm, setActiveForm] = useState<ActiveForm>(null);
  const [manageOpen, setManageOpen] = useState(false);

  const [northStarEditing, setNorthStarEditing] = useState(false);
  const [northStarDraft, setNorthStarDraft] = useState(
    project.description ?? "",
  );
  const [northStarSaving, setNorthStarSaving] = useState(false);
  const [northStarError, setNorthStarError] = useState<string | null>(null);

  const [rTitle, setRTitle] = useState("");
  const [rCategory, setRCategory] = useState<ReferenceCategory>("REFERENCE");
  const [rDescription, setRDescription] = useState("");
  const [rSourceAttribution, setRSourceAttribution] = useState("");
  const [rMode, setRMode] = useState<"file" | "url">("file");
  const [rExternalUrl, setRExternalUrl] = useState("");
  const [rFileUrl, setRFileUrl] = useState("");
  const [rFileType, setRFileType] = useState("");
  const [rSaving, setRSaving] = useState(false);

  useEffect(() => {
    setNorthStarDraft(project.description ?? "");
  }, [project.description]);

  const loadCreativeData = useCallback(async () => {
    const scope = loadScopeRef.current;
    if (!scope || scope.projectId !== projectId || scope.inFlight) return;
    scope.inFlight = true;
    setLoading(true);

    try {
      const [nextTreatments, nextReferences, nextScripts, nextShotLists] =
        await Promise.all([
          adminJson<Treatment[]>(
            `/api/production/projects/${projectId}/treatments`,
            { credentials: "include" },
            "Failed to load treatments",
          ),
          adminJson<ReferenceItem[]>(
            `/api/production/projects/${projectId}/references`,
            { credentials: "include" },
            "Failed to load creative references",
          ),
          adminJson<ScriptSummary[]>(
            `/api/production/projects/${projectId}/scripts`,
            { credentials: "include" },
            "Failed to load scripts",
          ),
          adminJson<ShotListSummary[]>(
            `/api/production/shotlists?projectId=${projectId}`,
            { credentials: "include" },
            "Failed to load shot lists",
          ),
        ]);

      if (loadScopeRef.current !== scope) return;
      if (
        !Array.isArray(nextTreatments) ||
        !nextTreatments.every(isTreatment) ||
        !Array.isArray(nextReferences) ||
        !nextReferences.every(isReference) ||
        !Array.isArray(nextScripts) ||
        !nextScripts.every(isScript) ||
        !Array.isArray(nextShotLists) ||
        !nextShotLists.every((list) => isShotListSummary(list, projectId))
      ) {
        throw new Error("Invalid creative collection response");
      }

      // A shot list detail that failed used to collapse into `null` and get
      // filtered out below, so the shot count and the storyboard coverage
      // numbers came out lower than the truth with nothing on screen saying
      // part of the data never arrived. The other lists still render; the
      // failure is kept so the readiness figures can be marked incomplete.
      const detailResults = await Promise.all(
        nextShotLists.map((list) =>
          adminJson<ShotListDetail>(
            `/api/production/shotlists/${list.id}`,
            { credentials: "include" },
            "Failed to load shot list detail",
          )
            .then((detail) => {
              if (!isShotListDetail(detail, list.id, projectId)) {
                throw new Error("Invalid shot list detail response");
              }
              return { ok: true as const, detail };
            })
            .catch((error: unknown) => ({ ok: false as const, error })),
        ),
      );

      if (loadScopeRef.current !== scope) return;

      const loadedDetails: ShotListDetail[] = [];
      let firstDetailFailure: unknown = null;
      for (const result of detailResults) {
        if (result.ok) {
          loadedDetails.push(result.detail);
        } else if (firstDetailFailure === null) {
          firstDetailFailure = result.error;
        }
      }

      setTreatments(nextTreatments);
      setReferences(nextReferences);
      setScripts(nextScripts);
      setShotLists(nextShotLists);
      setShotListDetails((previous) => {
        const knownDetails = new Map(previous.map((list) => [list.id, list]));
        for (const list of loadedDetails) knownDetails.set(list.id, list);
        // Keep the last loaded frames for a failed retry, but only for lists
        // still on this project. The incomplete marker remains until recovery.
        return nextShotLists.flatMap((list) => knownDetails.get(list.id) ?? []);
      });
      setLoadError(null);
      setShotDetailError(
        firstDetailFailure === null
          ? null
          : loadFailureMessage(firstDetailFailure, "shot list detail"),
      );
    } catch (error) {
      if (loadScopeRef.current !== scope) return;
      setLoadError(
        adminErrorMessage(
          error,
          "The creative workspace could not be loaded. Try again.",
        ),
      );
    } finally {
      if (loadScopeRef.current === scope) {
        scope.inFlight = false;
        setLoading(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    const scope = { projectId, inFlight: false };
    loadScopeRef.current = scope;
    setTreatments([]);
    setReferences([]);
    setScripts([]);
    setShotLists([]);
    setShotListDetails([]);
    setLoadError(null);
    setShotDetailError(null);
    void loadCreativeData();
    return () => {
      if (loadScopeRef.current === scope) loadScopeRef.current = null;
    };
  }, [loadCreativeData, projectId]);

  const collectionsIncomplete = loading || Boolean(loadError);
  const coverageIncomplete = collectionsIncomplete || Boolean(shotDetailError);
  const incompleteStatus = loading ? "Loading" : "Not Loaded";
  const recoveryError = loadError ?? shotDetailError;

  const creativeState = useMemo(() => {
    const latestTreatment = treatments[0] ?? null;
    const approvedTreatment =
      treatments.find((treatment) => treatment.status === "APPROVED") ?? null;
    const currentTreatment = approvedTreatment ?? latestTreatment;
    const refsByCategory = new Map<string, ReferenceItem[]>();

    for (const reference of references) {
      const group = refsByCategory.get(reference.category) ?? [];
      group.push(reference);
      refsByCategory.set(reference.category, group);
    }

    const scriptRefs = refsByCategory.get("SCRIPT") ?? [];
    const storyboardRefs = refsByCategory.get("STORYBOARD") ?? [];
    const moodRefs = refsByCategory.get("MOOD") ?? [];
    const visualRefs = refsByCategory.get("REFERENCE") ?? [];
    const noteRefs = [
      ...(refsByCategory.get("BRIEF") ?? []),
      ...(refsByCategory.get("OTHER") ?? []),
    ];
    const allShots = shotListDetails.flatMap((list) =>
      list.shots.map((shot) => ({
        ...shot,
        shotListId: list.id,
        shotListTitle: list.title,
        scheduleDayId: list.scheduleDayId,
      })),
    );
    const totalShotCount = coverageIncomplete
      ? shotLists.reduce(
          (sum, list) =>
            sum +
            (list._count?.shots ??
              shotListDetails.find((detail) => detail.id === list.id)?.shots
                .length ??
              0),
          0,
        )
      : allShots.length;
    const storyboardShotCount = allShots.filter((shot) =>
      Boolean(shot.imageUrl),
    ).length;
    const storyboardFrameCount = storyboardRefs.length + storyboardShotCount;
    const uncoveredShotCount = Math.max(
      0,
      totalShotCount - storyboardShotCount,
    );
    const linkedShootDays = new Set(
      shotLists.map((list) => list.scheduleDayId).filter(Boolean),
    ).size;
    const linkedLocations = allShots.filter((shot) =>
      Boolean(shot.locationId),
    ).length;
    const gearSignals = allShots.filter((shot) =>
      Boolean(shot.equipment || shot.lighting),
    ).length;
    const clientNeedsRevision = treatments.some(
      (treatment) => treatment.status === "REVISION_REQUESTED",
    );

    const visualThumbs = [
      ...references
        .filter(
          (reference) => reference.fileUrl && isImageType(reference.fileType),
        )
        .map((reference) => ({
          id: `reference-${reference.id}`,
          src: reference.fileUrl!,
          alt: reference.title,
          label: referenceCategoryLabel(reference.category),
          detail:
            reference.category === "MOOD"
              ? ("moodboards" as DetailKind)
              : reference.category === "STORYBOARD"
                ? ("storyboard" as DetailKind)
                : ("references" as DetailKind),
        })),
      ...allShots
        .filter((shot) => Boolean(shot.imageUrl))
        .map((shot) => ({
          id: `shot-${shot.id}`,
          src: shot.imageUrl!,
          alt: `${shot.shotNumber} ${shot.description}`,
          label: "Storyboard frame",
          detail: "storyboard" as DetailKind,
        })),
    ];

    const treatmentStatus = currentTreatment
      ? compactStatus(currentTreatment.status)
      : "Missing";
    // Read the real Script model (scripts are ordered version desc, so [0] is
    // the latest), not the SCRIPT-category reference attachments.
    const latestScript = scripts[0] ?? null;
    const hasScript = scripts.length > 0;
    const scriptStatus = latestScript
      ? scriptStatusLabel(latestScript.status)
      : "Missing";
    const storyboardStatus = coverageIncomplete
      ? incompleteStatus
      : storyboardFrameCount > 0
        ? "Draft"
        : "Missing";
    const visualStatus = visualRefs.length > 0 ? "Draft" : "Missing";
    const shotListStatus = coverageIncomplete
      ? incompleteStatus
      : totalShotCount === 0
        ? "Missing"
        : uncoveredShotCount > 0
          ? "Incomplete"
          : "Locked";
    const moodStatus = moodRefs.length > 0 ? "Draft" : "Missing";
    const approvalStatus =
      currentTreatment?.status === "APPROVED"
        ? "Approved"
        : clientNeedsRevision
          ? "Needs revision"
          : "Client review";

    return {
      latestTreatment,
      approvedTreatment,
      currentTreatment,
      latestScript,
      hasScript,
      scriptCount: scripts.length,
      scriptRefs,
      storyboardRefs,
      moodRefs,
      visualRefs,
      noteRefs,
      allShots,
      totalShotCount,
      storyboardShotCount,
      storyboardFrameCount,
      uncoveredShotCount,
      linkedShootDays,
      linkedLocations,
      gearSignals,
      clientNeedsRevision,
      visualThumbs,
      readiness: [
        {
          label: "Treatment",
          status: collectionsIncomplete ? incompleteStatus : treatmentStatus,
        },
        {
          label: "Script",
          status: collectionsIncomplete ? incompleteStatus : scriptStatus,
        },
        { label: "Storyboard", status: storyboardStatus },
        {
          label: "Visual refs",
          status: collectionsIncomplete ? incompleteStatus : visualStatus,
        },
        { label: "Shot list", status: shotListStatus },
        {
          label: "Moodboard",
          status: collectionsIncomplete ? incompleteStatus : moodStatus,
        },
        {
          label: "Client approval",
          status: collectionsIncomplete ? incompleteStatus : approvalStatus,
        },
      ],
    };
  }, [
    collectionsIncomplete,
    coverageIncomplete,
    incompleteStatus,
    references,
    scripts,
    shotListDetails,
    shotLists,
    treatments,
  ]);

  function openReferenceForm(category: ReferenceCategory, title = "") {
    setManageOpen(false);
    setActiveForm("reference");
    setDetailKind(null);
    setRCategory(category);
    setRTitle(title);
  }

  const driftWarnings: Array<{
    id: string;
    title: string;
    action: string;
    onAction?: () => void;
    href?: string;
  }> = [];
  if (!coverageIncomplete && creativeState.uncoveredShotCount > 0) {
    driftWarnings.push({
      id: "shots-not-storyboarded",
      title: `${creativeState.uncoveredShotCount} shot${creativeState.uncoveredShotCount === 1 ? "" : "s"} not storyboarded.`,
      action: "Review shot list",
      onAction: () => setDetailKind("shot_list"),
    });
  }
  const unlinkedScheduleDays = Math.max(
    0,
    project.scheduleDays.length - creativeState.linkedShootDays,
  );
  if (
    !collectionsIncomplete &&
    project.scheduleDays.length > 0 &&
    unlinkedScheduleDays > 0
  ) {
    driftWarnings.push({
      id: "schedule-shot-list-gap",
      title: `${unlinkedScheduleDays} shoot day${unlinkedScheduleDays === 1 ? "" : "s"} not linked to a shot list.`,
      action: "Review schedule",
      href: `/app/production/projects/${projectId}?tab=schedule`,
    });
  }
  if (
    !collectionsIncomplete &&
    !creativeState.currentTreatment &&
    project.phase !== "brief"
  ) {
    driftWarnings.push({
      id: "missing-treatment",
      title: "Treatment is missing before production planning.",
      action: "Build treatment",
      href: `/app/production/projects/${projectId}/treatment`,
    });
  }
  if (
    !collectionsIncomplete &&
    project.deliverableNotes &&
    !creativeState.hasScript
  ) {
    driftWarnings.push({
      id: "deliverables-no-script",
      title: "Deliverables exist without script context.",
      action: "Add script",
      href: `/app/production/projects/${projectId}/script`,
    });
  }
  if (creativeState.gearSignals > 0 && project.projectEquipment.length === 0) {
    driftWarnings.push({
      id: "gear-not-in-plan",
      title: `${creativeState.gearSignals} ${coverageIncomplete ? "loaded " : ""}shot${creativeState.gearSignals === 1 ? "" : "s"} carry gear or lighting notes before equipment is planned.`,
      action: "Review equipment",
      href: `/app/production/projects/${projectId}?tab=equipment`,
    });
  }
  const visibleDriftWarnings = driftWarnings.slice(0, 3);

  const saveNorthStar = useCallback(async () => {
    setNorthStarSaving(true);
    setNorthStarError(null);
    try {
      const updated = await adminJson<ProjectDetail>(
        `/api/production/projects/${projectId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ description: northStarDraft.trim() || null }),
        },
        "Failed to save creative north star",
      );
      onNorthStarSaved?.(updated.description ?? null);
      setNorthStarEditing(false);
    } catch (error) {
      setNorthStarError(
        adminErrorMessage(
          error,
          "The creative north star could not be saved. Try again.",
        ),
      );
    } finally {
      setNorthStarSaving(false);
    }
  }, [northStarDraft, onNorthStarSaved, projectId]);

  const handleCreateReference = useCallback(async () => {
    if (!rTitle.trim()) return;
    setRSaving(true);
    try {
      const nextReference = await adminJson<ReferenceItem>(
        `/api/production/projects/${projectId}/references`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: rTitle,
            category: rCategory,
            description: rDescription || undefined,
            sourceAttribution: rSourceAttribution || undefined,
            fileUrl: rMode === "file" ? rFileUrl || undefined : undefined,
            externalUrl:
              rMode === "url" ? rExternalUrl || undefined : undefined,
            fileType: rMode === "file" ? rFileType || undefined : undefined,
          }),
        },
        "Failed to create creative reference",
      );
      setReferences((current) => [...current, nextReference]);
      setActiveForm(null);
      setRTitle("");
      setRCategory("REFERENCE");
      setRDescription("");
      setRSourceAttribution("");
      setRExternalUrl("");
      setRFileUrl("");
      setRFileType("");
      setRMode("file");
    } finally {
      setRSaving(false);
    }
  }, [
    projectId,
    rCategory,
    rDescription,
    rExternalUrl,
    rFileType,
    rFileUrl,
    rMode,
    rSourceAttribution,
    rTitle,
  ]);

  const handleDeleteReference = useCallback(
    async (refId: string) => {
      if (
        !(await confirm({
          message: "Delete this creative reference?",
          destructive: true,
        }))
      )
        return;
      const response = await fetch(
        `/api/production/projects/${projectId}/references/${refId}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );
      if (response.ok) {
        setReferences((current) =>
          current.filter((reference) => reference.id !== refId),
        );
      } else {
        toast.error("The reference could not be deleted. Try again.");
      }
    },
    [confirm, projectId],
  );

  const treatmentSlideCount =
    creativeState.currentTreatment?._count?.slides ?? 0;
  const rows = [
    {
      name: "Director's Treatment",
      status: creativeState.currentTreatment
        ? compactStatus(creativeState.currentTreatment.status)
        : "Missing",
      meta: creativeState.currentTreatment
        ? `v${creativeState.currentTreatment.version}${treatmentSlideCount > 0 ? ` · ${plural(treatmentSlideCount, "slide")}` : ""} · Updated ${formatDate(creativeState.currentTreatment.updatedAt)}`
        : "The pitch document. Built in the treatment builder.",
      actionLabel: creativeState.currentTreatment ? "Open" : "Build",
      href: `/app/production/projects/${projectId}/treatment`,
    },
    {
      name: "Script",
      status: creativeState.hasScript
        ? scriptStatusLabel(creativeState.latestScript!.status)
        : "Missing",
      meta: creativeState.latestScript
        ? `v${creativeState.latestScript.version}${creativeState.latestScript.pageCount ? ` · ${plural(creativeState.latestScript.pageCount, "page")}` : ""} · Updated ${formatDate(creativeState.latestScript.updatedAt)}`
        : "Attach the script file, or a link to where it lives.",
      actionLabel: creativeState.hasScript ? "Open" : "Add",
      href: `/app/production/projects/${projectId}/script`,
    },
    {
      name: "Storyboard",
      status: coverageIncomplete
        ? incompleteStatus
        : creativeState.storyboardFrameCount > 0
          ? "Draft"
          : "Missing",
      meta: coverageIncomplete
        ? `${plural(creativeState.storyboardFrameCount, "loaded frame")} · coverage incomplete`
        : creativeState.storyboardFrameCount > 0
          ? `${plural(creativeState.storyboardFrameCount, "frame")} · ${plural(creativeState.linkedShootDays, "linked shoot day")}`
          : "Frames per shot. Upload a board, or add images to shots.",
      actionLabel: coverageIncomplete
        ? "Review"
        : creativeState.storyboardFrameCount > 0
          ? "Open"
          : "Add",
      onAction:
        coverageIncomplete || creativeState.storyboardFrameCount > 0
          ? () => setDetailKind("storyboard")
          : () => openReferenceForm("STORYBOARD"),
    },
    {
      name: "Visual References",
      status: creativeState.visualRefs.length > 0 ? "Draft" : "Missing",
      meta:
        creativeState.visualRefs.length > 0
          ? `${plural(creativeState.visualRefs.length, "reference")} · production visual guide`
          : "Stills and links that set the look for every department.",
      actionLabel: creativeState.visualRefs.length > 0 ? "Open" : "Add",
      onAction:
        creativeState.visualRefs.length > 0
          ? () => setDetailKind("references")
          : () => openReferenceForm("REFERENCE"),
    },
    {
      name: "Moodboards",
      status: creativeState.moodRefs.length > 0 ? "Draft" : "Missing",
      meta:
        creativeState.moodRefs.length > 0
          ? plural(creativeState.moodRefs.length, "moodboard reference")
          : "Direction for lighting, art, wardrobe, and camera.",
      actionLabel: creativeState.moodRefs.length > 0 ? "Open" : "Add",
      onAction:
        creativeState.moodRefs.length > 0
          ? () => setDetailKind("moodboards")
          : () => openReferenceForm("MOOD"),
    },
    {
      name: "Shot List",
      status: coverageIncomplete
        ? incompleteStatus
        : creativeState.totalShotCount === 0
          ? "Missing"
          : creativeState.uncoveredShotCount > 0
            ? "Incomplete"
            : "Locked",
      meta: coverageIncomplete
        ? `${plural(creativeState.totalShotCount, "planned shot")} in loaded lists · coverage incomplete`
        : creativeState.totalShotCount > 0
          ? `${plural(creativeState.totalShotCount, "planned shot")} · ${plural(creativeState.uncoveredShotCount, "not storyboarded shot", "not storyboarded shots")}`
          : "The shots for a scene or a day. Add creates the first one.",
      actionLabel:
        coverageIncomplete || creativeState.totalShotCount > 0
          ? "Review"
          : "Add",
      onAction:
        coverageIncomplete || creativeState.totalShotCount > 0
          ? () => setDetailKind("shot_list")
          : undefined,
      href:
        coverageIncomplete || creativeState.totalShotCount > 0
          ? undefined
          : `/app/production/projects/${projectId}/shotlists/new`,
    },
    {
      name: "Creative Notes",
      status:
        creativeState.noteRefs.length > 0 ||
        treatments.some((treatment) => treatment.revisionNotes)
          ? "Draft"
          : "Missing",
      meta:
        creativeState.noteRefs.length > 0 ||
        treatments.some((treatment) => treatment.revisionNotes)
          ? `${plural(creativeState.noteRefs.length + treatments.filter((treatment) => treatment.revisionNotes).length, "note")}`
          : "Open questions against the treatment, script, and boards.",
      actionLabel:
        creativeState.noteRefs.length > 0 ||
        treatments.some((treatment) => treatment.revisionNotes)
          ? "Open"
          : "Add",
      onAction:
        creativeState.noteRefs.length > 0 ||
        treatments.some((treatment) => treatment.revisionNotes)
          ? () => setDetailKind("notes")
          : () => openReferenceForm("OTHER"),
    },
    {
      name: "Client Feedback",
      status: creativeState.clientNeedsRevision
        ? "Needs revision"
        : creativeState.currentTreatment?.status === "APPROVED"
          ? "Approved"
          : "Missing",
      meta: creativeState.clientNeedsRevision
        ? "Treatment revision requested."
        : creativeState.currentTreatment?.status === "APPROVED"
          ? "Creative approval is current."
          : "Fills in once the client approves or returns the treatment.",
      actionLabel:
        creativeState.clientNeedsRevision || creativeState.currentTreatment
          ? "Open"
          : "Add",
      onAction:
        creativeState.clientNeedsRevision || creativeState.currentTreatment
          ? () => setDetailKind("client_feedback")
          : () => openReferenceForm("OTHER", "Client feedback"),
    },
  ];

  return (
    <div className="space-y-7">
      <section className="border-b border-card-border/60 pb-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="max-w-4xl">
            <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
              Creative North Star
            </div>
            {northStarEditing ? (
              <div className="mt-3 space-y-3">
                <textarea
                  aria-label="Add the one-sentence visual direction for this project."
                  value={northStarDraft}
                  onChange={(event) => setNorthStarDraft(event.target.value)}
                  rows={3}
                  className="w-full border border-card-border bg-black/45 px-4 py-3 text-lg leading-relaxed text-white outline-none transition-colors placeholder:text-muted focus:border-steel"
                  placeholder="Add the one-sentence visual direction for this project."
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={saveNorthStar}
                    disabled={northStarSaving}
                    className="border border-steel bg-steel px-4 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
                  >
                    {northStarSaving ? "Saving..." : "Save north star"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNorthStarDraft(project.description ?? "");
                      setNorthStarEditing(false);
                    }}
                    className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
                  >
                    Cancel
                  </button>
                  {northStarError ? (
                    <span className="text-xs text-amber-200">
                      {northStarError}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : project.description ? (
              <button
                type="button"
                onClick={() => setNorthStarEditing(true)}
                className="mt-3 max-w-4xl text-left text-2xl font-light leading-snug text-white transition-colors hover:text-steel md:text-3xl"
              >
                {project.description}
              </button>
            ) : (
              <div className="mt-3">
                <p className="text-sm text-muted">
                  No creative north star yet.
                </p>
                <button
                  type="button"
                  onClick={() => setNorthStarEditing(true)}
                  className="mt-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
                >
                  Add Creative North Star
                </button>
              </div>
            )}
          </div>

          <button type="button" hidden data-project-add-door onClick={() => setManageOpen(true)} />
        </div>
        {/* The tab's one Add door, in the same sheet every other project tab
            uses. It carries the rows the old dropdown menu did; each
            opens the same builder, form or page. */}
        {manageOpen ? (
        <DialogShell
          open={manageOpen}
          onClose={() => setManageOpen(false)}
          title="Add creative"
          description="Pick what you are adding."
        >
          <ul className="divide-y divide-card-border">
            <AddSheetRow
              name="Treatment"
              detail="Build the treatment in the builder."
              action={
                <Link
                  href={`/app/production/projects/${projectId}/treatment`}
                  onClick={() => setManageOpen(false)}
                  className={sheetPrimaryClasses}
                >
                  Open builder
                </Link>
              }
            />
            {(
              [
                ["Script", "The script or a link to it.", "SCRIPT", undefined, "Add script"],
                ["Storyboard", "Boards as files or a link.", "STORYBOARD", undefined, "Add storyboard"],
                ["Reference", "A look, frame or clip to aim at.", "REFERENCE", undefined, "Add reference"],
                ["Moodboard", "A board of tone and texture.", "MOOD", undefined, "Add moodboard"],
                ["Client feedback", "Notes or marked-up files from the client.", "OTHER", "Client feedback", "Add client feedback"],
              ] as const
            ).map(([name, detail, kind, title, cta]) => (
              <AddSheetRow
                key={name}
                name={name}
                detail={detail}
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setManageOpen(false);
                      openReferenceForm(kind, title);
                    }}
                    className={sheetActionClasses}
                  >
                    {cta}
                  </button>
                }
              />
            ))}
            <AddSheetRow
              name="Shot list"
              detail="The shots for a scene or a day."
              action={
                <Link
                  href={`/app/production/projects/${projectId}/shotlists/new`}
                  className={sheetActionClasses}
                >
                  Add shot list
                </Link>
              }
            />
          </ul>
        </DialogShell>
        ) : null}
      </section>

      <section className="space-y-2">
        <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
          Creative Checklist
        </div>
        <div className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-chrome">
          {creativeState.readiness.map((item, index) => (
            <span key={item.label} className="flex items-center gap-x-2">
              {index > 0 ? <span className="text-muted/60">·</span> : null}
              <span>{item.label}</span>
              <ReadinessStatus label={item.status} />
            </span>
          ))}
        </div>
        {recoveryError ? (
          <LoadFailureNotice
            what={loadError ? "creative workspace" : "shot list detail"}
            detail={`${recoveryError} Creative coverage is incomplete until these reads succeed. Loaded material stays available below.`}
            onRetry={() => void loadCreativeData()}
            retrying={loading}
            compact
          />
        ) : null}
      </section>

      {activeForm === "reference" ? (
        <section className="border-y border-card-border/70 py-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Add {REFERENCE_CATEGORY_LABELS[rCategory]}
            </h3>
            <button
              type="button"
              onClick={() => setActiveForm(null)}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]"
            >
              Close
            </button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <input
              type="text"
              value={rTitle}
              onChange={(event) => setRTitle(event.target.value)}
              className="border border-card-border bg-black/55 px-4 py-3 text-sm text-white outline-none focus:border-steel"
              placeholder={`${REFERENCE_CATEGORY_LABELS[rCategory]} title`}
            />
            <select
              value={rCategory}
              onChange={(event) =>
                setRCategory(event.target.value as ReferenceCategory)
              }
              className="border border-card-border bg-black/55 px-4 py-3 text-sm text-white outline-none focus:border-steel"
            >
              {REFERENCE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {REFERENCE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </div>
          <textarea
            aria-label="Short production note"
            value={rDescription}
            onChange={(event) => setRDescription(event.target.value)}
            rows={2}
            className="mt-4 w-full border border-card-border bg-black/55 px-4 py-3 text-sm text-white outline-none focus:border-steel"
            placeholder="Short production note"
          />
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setRMode("file")}
              className={`border px-3 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${rMode === "file" ? "border-steel text-steel" : "border-card-border text-muted hover:text-white"}`}
            >
              File
            </button>
            <button
              type="button"
              onClick={() => setRMode("url")}
              className={`border px-3 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${rMode === "url" ? "border-steel text-steel" : "border-card-border text-muted hover:text-white"}`}
            >
              URL
            </button>
          </div>
          {rMode === "file" ? (
            <div className="mt-4">
              {rFileUrl ? (
                <div className="flex items-center justify-between gap-3 border border-card-border/60 px-3 py-2 text-xs text-chrome">
                  <span>File attached.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRFileUrl("");
                      setRFileType("");
                    }}
                    className="text-red-300/80 hover:text-red-200"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <FileUpload
                  accept={FILE_UPLOAD_ACCEPT}
                  maxSizeMB={MAX_FILE_SIZE_MB}
                  onUpload={(result) => {
                    setRFileUrl(result.url);
                    setRFileType(result.fileType);
                  }}
                  label="Attach file or image"
                />
              )}
            </div>
          ) : (
            <input
              aria-label="https://..."
              type="url"
              value={rExternalUrl}
              onChange={(event) => setRExternalUrl(event.target.value)}
              className="mt-4 w-full border border-card-border bg-black/55 px-4 py-3 text-sm text-white outline-none focus:border-steel"
              placeholder="https://..."
            />
          )}
          <input
            aria-label="Source or attribution"
            type="text"
            value={rSourceAttribution}
            onChange={(event) => setRSourceAttribution(event.target.value)}
            className="mt-4 w-full border border-card-border bg-black/55 px-4 py-3 text-sm text-white outline-none focus:border-steel"
            placeholder="Source or attribution"
          />
          <button
            type="button"
            onClick={handleCreateReference}
            disabled={rSaving || !rTitle.trim()}
            className="mt-4 border border-steel bg-steel px-4 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {rSaving ? "Saving..." : "Add creative item"}
          </button>
        </section>
      ) : null}

      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            Creative Source Checklist
          </div>
          {loading ? (
            <span className="text-xs text-muted">Loading...</span>
          ) : null}
        </div>
        <div className="border-t border-card-border/55">
          {rows.map((row) => (
            <SourceRow
              key={row.name}
              {...row}
              status={collectionsIncomplete ? incompleteStatus : row.status}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
            Visual Reference Strip
          </div>
          {creativeState.visualThumbs.length > 6 ? (
            <button
              type="button"
              onClick={() => setDetailKind("references")}
              className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
            >
              View all references
            </button>
          ) : null}
        </div>
        {coverageIncomplete ? (
          <p className="text-xs text-muted">
            {loading
              ? "Loading creative material."
              : "Creative material is not fully loaded."}{" "}
            Any frames shown are the last loaded material, not a complete
            coverage check.
          </p>
        ) : null}
        {creativeState.visualThumbs.length === 0 && !coverageIncomplete ? (
          <EmptyState
            title="No visual references attached."
            detail="The strip shows the image references and storyboard frames on this project, six at a time. They are added from + Add at the top of this tab, under Add reference or Add storyboard. An image file shows as a thumbnail here; a link shows in the reference list instead."
          />
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {creativeState.visualThumbs.slice(0, 6).map((thumb) => (
              <button
                key={thumb.id}
                type="button"
                onClick={() => setDetailKind(thumb.detail)}
                className="group relative h-24 w-36 shrink-0 overflow-hidden bg-card-border/30"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumb.src}
                  alt={thumb.alt}
                  className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
                />
                <span className="absolute bottom-1 left-1 bg-black/70 px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)]">
                  {thumb.label}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="text-[10px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)]">
          Creative Conflicts
        </div>
        {coverageIncomplete ? (
          <p className="text-sm text-chrome">
            The creative check is not finished until the creative material loads.
            Review any known issues below, then load it again.
          </p>
        ) : null}
        {visibleDriftWarnings.length === 0 && !coverageIncomplete ? (
          <p className="text-sm text-chrome">Nothing in the creative is out of step.</p>
        ) : (
          <div className="divide-y divide-card-border/50 border-t border-card-border/50">
            {visibleDriftWarnings.map((warning) => (
              <div
                key={warning.id}
                className="grid gap-3 py-3 md:grid-cols-[minmax(0,1fr)_150px] md:items-center"
              >
                <p className="text-sm text-chrome">{warning.title}</p>
                {warning.href ? (
                  <Link
                    href={warning.href}
                    className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)] md:text-right"
                  >
                    {warning.action}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={warning.onAction}
                    className="text-left text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)] md:text-right"
                  >
                    {warning.action}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {detailKind ? (
        <CreativeDetailDrawer
          kind={detailKind}
          shotLists={shotLists}
          shotListDetails={shotListDetails}
          scriptRefs={creativeState.scriptRefs}
          storyboardRefs={creativeState.storyboardRefs}
          moodRefs={creativeState.moodRefs}
          visualRefs={creativeState.visualRefs}
          noteRefs={creativeState.noteRefs}
          totalShotCount={creativeState.totalShotCount}
          uncoveredShotCount={creativeState.uncoveredShotCount}
          storyboardShotCount={creativeState.storyboardShotCount}
          linkedShootDays={creativeState.linkedShootDays}
          linkedLocations={creativeState.linkedLocations}
          gearSignals={creativeState.gearSignals}
          collectionsIncomplete={collectionsIncomplete}
          coverageIncomplete={coverageIncomplete}
          loading={loading}
          recoveryError={recoveryError}
          onRetry={() => void loadCreativeData()}
          onClose={() => setDetailKind(null)}
          onDeleteReference={handleDeleteReference}
          projectId={projectId}
        />
      ) : null}

      {ConfirmDialogEl}
    </div>
  );
}

function CreativeDetailDrawer({
  kind,
  shotLists,
  shotListDetails,
  scriptRefs,
  storyboardRefs,
  moodRefs,
  visualRefs,
  noteRefs,
  totalShotCount,
  uncoveredShotCount,
  storyboardShotCount,
  linkedShootDays,
  linkedLocations,
  gearSignals,
  collectionsIncomplete,
  coverageIncomplete,
  loading,
  recoveryError,
  onRetry,
  onClose,
  onDeleteReference,
  projectId,
}: {
  kind: DetailKind;
  shotLists: ShotListSummary[];
  shotListDetails: ShotListDetail[];
  scriptRefs: ReferenceItem[];
  storyboardRefs: ReferenceItem[];
  moodRefs: ReferenceItem[];
  visualRefs: ReferenceItem[];
  noteRefs: ReferenceItem[];
  totalShotCount: number;
  uncoveredShotCount: number;
  storyboardShotCount: number;
  linkedShootDays: number;
  linkedLocations: number;
  gearSignals: number;
  collectionsIncomplete: boolean;
  coverageIncomplete: boolean;
  loading: boolean;
  recoveryError: string | null;
  onRetry: () => void;
  onClose: () => void;
  onDeleteReference: (id: string) => void;
  projectId: string;
}) {
  const allShots = shotListDetails.flatMap((list) =>
    list.shots.map((shot) => ({ ...shot, shotList: list })),
  );
  const referenceSet =
    kind === "script"
      ? scriptRefs
      : kind === "storyboard"
        ? storyboardRefs
        : kind === "moodboards"
          ? moodRefs
          : kind === "notes" || kind === "client_feedback"
            ? noteRefs
            : visualRefs;

  return (
    <DialogShell
      open
      onClose={onClose}
      title={`Creative Detail: ${DETAIL_TITLES[kind]}`}
      variant="drawer"
      maxWidthClass="max-w-2xl"
    >
      {/* The panel owns its surface. Without min-h-full the drawer stopped at
          its content and the shell showed below it, and the header's literal
          #0d0d0d at 95% let the shell read through the one band that has to
          stay legible while the body scrolls under it. */}
      <div className="min-h-full bg-black">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-card-border bg-black/95 px-5 py-4 backdrop-blur">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Creative Detail
            </div>
            <h2 className="mt-1 text-lg font-semibold uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              {DETAIL_TITLES[kind]}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
          >
            Close
          </button>
        </div>

        <div className="space-y-6 px-5 py-5">
          {recoveryError ? (
            <LoadFailureNotice
              what="creative workspace"
              detail={`${recoveryError} Coverage is incomplete. Loaded material and this drawer stay available while you retry.`}
              onRetry={onRetry}
              retrying={loading}
              compact
            />
          ) : loading ? (
            <p role="status" className="text-sm text-muted">
              Loading creative material. Coverage is not confirmed yet.
            </p>
          ) : null}
          {kind === "shot_list" ? (
            <div>
              <DetailLine
                label="Shots"
                value={`${plural(totalShotCount, "planned shot")}${coverageIncomplete ? " in loaded lists; coverage incomplete" : ""}`}
              />
              <DetailLine
                label="Storyboard coverage"
                value={
                  coverageIncomplete
                    ? `${plural(storyboardShotCount, "loaded shot with frame")} · missing total not confirmed`
                    : `${storyboardShotCount} covered / ${uncoveredShotCount} missing`
                }
              />
              <DetailLine
                label="Linked to schedule"
                value={`${plural(linkedShootDays, "linked shoot day")}${collectionsIncomplete ? " in loaded lists; not fully loaded" : ""}`}
              />
              <DetailLine
                label="Linked to locations"
                value={`${plural(linkedLocations, "linked location")}${coverageIncomplete ? " in loaded shots; incomplete" : ""}`}
              />
              <DetailLine
                label="Linked to gear"
                value={`${plural(gearSignals, "shot with gear or lighting note")}${coverageIncomplete ? "; loaded shots only, incomplete" : ""}`}
              />
              {shotLists.length === 0 && !coverageIncomplete ? (
                <EmptyState
                  title="No shot lists yet."
                  detail="The counts above are read off shot lists, so they stay at zero until one exists. A shot list is the shots for a scene or a day, and it is created on the Shot Lists tab or from Add shot list below."
                  action={{
                    label: "Shot lists",
                    href: `/app/production/projects/${projectId}?tab=shotlists`,
                  }}
                />
              ) : (
                <div className="mt-4 divide-y divide-card-border/50 border-y border-card-border/50">
                  {shotLists.map((list) => (
                    <div
                      key={list.id}
                      className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_80px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-white">{list.title}</div>
                        <div className="text-xs text-muted">
                          {plural(list._count?.shots ?? 0, "shot")} ·{" "}
                          {list.scheduleDayId
                            ? "linked to schedule"
                            : "not scheduled"}
                        </div>
                      </div>
                      <Link
                        href={`/app/production/projects/${projectId}/shotlists/${list.id}`}
                        className="text-steel hover:text-white"
                      >
                        Open
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {kind === "storyboard" ? (
            <div>
              <DetailLine
                label="Frames"
                value={`${plural(storyboardRefs.length + storyboardShotCount, "frame")}${coverageIncomplete ? "; loaded material only, incomplete" : ""}`}
              />
              <DetailLine
                label="Linked shots"
                value={`${plural(storyboardShotCount, "shot with frame")}${coverageIncomplete ? "; loaded shots only, incomplete" : ""}`}
              />
              <DetailLine
                label="Shoot days"
                value={`${plural(linkedShootDays, "linked shoot day")}${collectionsIncomplete ? " in loaded lists; not fully loaded" : ""}`}
              />
              <DetailLine
                label="Missing shots"
                value={
                  coverageIncomplete
                    ? "Not confirmed until all shot details load"
                    : uncoveredShotCount > 0
                      ? `${uncoveredShotCount} shots not storyboarded`
                      : "No gaps visible"
                }
              />
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ...storyboardRefs.filter(
                    (item) => item.fileUrl && isImageType(item.fileType),
                  ),
                  ...allShots
                    .filter((shot) => shot.imageUrl)
                    .map(
                      (shot) =>
                        ({
                          id: shot.id,
                          title: `${shot.shotNumber} ${shot.description}`,
                          category: "STORYBOARD",
                          description: shot.shotList.title,
                          sourceAttribution: null,
                          fileUrl: shot.imageUrl,
                          externalUrl: null,
                          fileType: "image/shot",
                          sortOrder: 0,
                          createdAt: shot.shotList.createdAt,
                          updatedAt: shot.shotList.updatedAt,
                        }) as ReferenceItem,
                    ),
                ]
                  .slice(0, 12)
                  .map((item) => (
                    <div
                      key={item.id}
                      className="overflow-hidden bg-card-border/25"
                    >
                      {item.fileUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.fileUrl}
                          alt={item.title}
                          className="h-28 w-full object-cover"
                        />
                      ) : null}
                      <div className="p-2 text-[11px] text-chrome">
                        {item.title}
                      </div>
                    </div>
                  ))}
              </div>
              {storyboardRefs.length + storyboardShotCount === 0 &&
              !coverageIncomplete ? (
                <EmptyState
                  title="No storyboard frames attached."
                  detail="Frames arrive two ways. Upload a board as a storyboard reference from + Add, or attach an image to a shot on a shot list, which counts that shot as covered. The missing-shots count above is the shots with no frame either way."
                />
              ) : null}
            </div>
          ) : null}

          {kind !== "shot_list" && kind !== "storyboard" ? (
            <div>
              <DetailLine
                label="Count"
                value={`${plural(referenceSet.length, kind === "moodboards" ? "moodboard reference" : "creative item")}${collectionsIncomplete ? "; loaded material only, incomplete" : ""}`}
              />
              <DetailLine
                label="Links"
                value={`${plural(referenceSet.filter((item) => item.fileUrl || item.externalUrl).length, "attached source")}${collectionsIncomplete ? "; loaded material only, incomplete" : ""}`}
              />
              <DetailLine
                label="Production links"
                value={
                  kind === "references"
                    ? "Link references to shots, locations, lighting, and department notes from the shot detail workflow."
                    : kind === "script"
                      ? "Use script beats to drive shots, schedule, and talent needs."
                      : kind === "moodboards"
                        ? "Use moodboards to guide lighting, art, wardrobe, camera, and location choices."
                        : "Track unresolved notes against treatment, script, storyboard, and shot list."
                }
              />
              {referenceSet.length === 0 && !collectionsIncomplete ? (
                <EmptyState
                  title={`No ${DETAIL_TITLES[kind].toLowerCase()} added.`}
                  detail={DETAIL_EMPTY_DETAIL[kind]}
                />
              ) : (
                <div className="mt-4 divide-y divide-card-border/50 border-y border-card-border/50">
                  {referenceSet.map((item) => (
                    <div
                      key={item.id}
                      className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_110px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-white">{item.title}</div>
                        <div className="mt-1 text-xs text-muted">
                          {referenceCategoryLabel(item.category)}
                          {item.sourceAttribution
                            ? ` · ${item.sourceAttribution}`
                            : ""}
                        </div>
                        {item.description ? (
                          <p className="mt-1 line-clamp-2 text-xs text-chrome">
                            {item.description}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex items-start gap-3 sm:justify-end">
                        <ResourceLink item={item} />
                        <button
                          type="button"
                          onClick={() => onDeleteReference(item.id)}
                          className="text-[10px] uppercase tracking-widest text-red-300/75 hover:text-red-200 font-[family-name:var(--font-heading)]"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {kind === "shot_list" ? (
            <Link
              href={`/app/production/projects/${projectId}/shotlists/new`}
              className="inline-flex text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
            >
              Add shot list
            </Link>
          ) : null}
        </div>
      </div>
    </DialogShell>
  );
}
