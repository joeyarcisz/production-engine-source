"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminFetchError, adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import type { TreatmentAgentContext, TreatmentAgentRequest, TreatmentImage, TreatmentSource } from "@/lib/treatment-agent-contract";
import { isTreatmentImage } from "@/lib/treatment-source-reader";
import { createTreatmentNavigationGuard, type TreatmentHistoryNavigation } from "@/lib/treatment-navigation";
import { treatmentDraftStore, type TreatmentDraftCopy, type TreatmentDraftRecovery, type TreatmentDraftScope, type TreatmentDraftSnapshot, type TreatmentManualDraft } from "@/lib/treatment-draft-recovery";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import SlideEditor from "./SlideEditor";
import VersionsPanel from "./VersionsPanel";
import ShareControls from "./ShareControls";
import TreatmentMaterials, { TREATMENT_IMAGE_DRAG_TYPE, treatmentImageUrl, uploadTreatmentImage } from "./TreatmentMaterials";
import TreatmentCanvas from "./TreatmentCanvas";
import TreatmentPrint from "./TreatmentPrint";
import styles from "./TreatmentWorkspace.module.css";

type TreatmentStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "REVISION_REQUESTED"
  | "APPROVED"
  | "SUPERSEDED";

type LayoutType =
  | "COVER"
  | "STATS_COLUMN"
  | "NUMBERED_LIST"
  | "TEST_ITEMS"
  | "THREE_COLUMN"
  | "SCHEDULE_GRID"
  | "LOCATION_THREE_COL"
  | "CLOSING";

export interface TreatmentSlideRow {
  id: string;
  slotKey: string;
  layoutType: LayoutType;
  sortOrder: number;
  enabled: boolean;
  kicker: string | null;
  heading: string | null;
  body: string | null;
  content: Record<string, unknown>;
  backgroundImageUrl: string | null;
  backgroundCropPosition: string | null;
  overlayDirection: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TreatmentWithSlides {
  id: string;
  projectId: string;
  version: number;
  title: string;
  status: TreatmentStatus;
  clientName: string | null;
  partnershipCredit: string | null;
  directorName: string | null;
  directorRole: string | null;
  tagline: string | null;
  viewToken: string | null;
  viewTokenExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  slides: TreatmentSlideRow[];
  files?: TreatmentVersionFile[];
  agentContext?: TreatmentAgentContext | null;
  fingerprint?: string;
}

export interface TreatmentVersionFile {
  id: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileSize: number;
}

export interface TreatmentVersionRow {
  id: string;
  version: number;
  title: string;
  status: TreatmentStatus;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  /**
   * Files attached to this version. Legacy treatments stored their whole
   * document as an uploaded PDF here; the Versions panel renders these as
   * open links so an older version is reachable. Empty for slide-based
   * versions created in the builder.
   */
  files: TreatmentVersionFile[];
}


type View = "workspace" | "review" | "versions" | "share";
type GenerationScope = "build" | "page" | "deck";
type RequestPayload = Omit<TreatmentAgentRequest, "requestId">;
type SavedRequest = { signature: string; request: TreatmentAgentRequest };

interface Props {
  tenantId?: string;
  userId?: string;
  projectId: string;
  projectTitle: string;
  projectClientName: string | null;
  projectBrief?: string;
  initialTreatment: TreatmentWithSlides | null;
  initialVersions: TreatmentVersionRow[];
  cornerLogoUrl?: string | null;
  /**
   * True on a closed job (Wrap's Close project). Passed as a prop, not read
   * from ProjectClosedContext: this component's existing tests exercise it
   * through hand-rolled hook shims (see tests/platform/treatment-agent-*)
   * that only implement useState/useRef/useCallback/useEffect/useMemo, so a
   * real useContext call here breaks under them. The write routes refuse a
   * closed job on their own either way; this only hides the controls.
   */
  projectClosed?: boolean;
}

/** A failed/uncertain request is retried with the same ID only for the same work. */
export function treatmentRequestFor(payload: RequestPayload, previous?: SavedRequest | null): SavedRequest {
  const signature = JSON.stringify(payload);
  return previous?.signature === signature ? previous : {
    signature,
    request: { ...payload, requestId: crypto.randomUUID() },
  };
}

function hasText(value: unknown): boolean {
  if (typeof value === "string") return Boolean(value.trim());
  if (Array.isArray(value)) return value.some(hasText);
  if (value && typeof value === "object") return Object.values(value).some(hasText);
  return false;
}

function hasDeckContent(treatment: TreatmentWithSlides | null) {
  return Boolean(treatment?.slides.some((slide) => hasText(slide.heading) || hasText(slide.body) || hasText(slide.content) || slide.backgroundImageUrl));
}

function initialDraftFor(treatment: TreatmentWithSlides | null): TreatmentDraftSnapshot {
  return {
    direction: treatment?.agentContext?.direction ?? "", sources: treatment?.agentContext?.sources ?? [], images: treatment?.agentContext?.images ?? [],
    revision: "", revisionScope: "page", activeSlot: treatment?.slides[0]?.slotKey ?? "cover",
    detailsOpen: false, materialsOpen: !hasDeckContent(treatment), view: "workspace", showBlankEditor: false, manualDrafts: {},
  };
}

function draftHasEdits(draft: TreatmentDraftSnapshot, treatment: TreatmentWithSlides | null) {
  return Boolean(draft.revision) || Object.values(draft.manualDrafts).some((page) => page.formDirty || page.metaDirty)
    || draft.direction !== (treatment?.agentContext?.direction ?? "")
    || JSON.stringify(draft.sources) !== JSON.stringify(treatment?.agentContext?.sources ?? [])
    || JSON.stringify(draft.images) !== JSON.stringify(treatment?.agentContext?.images ?? []);
}

function retainedCopyText(value: unknown, label = ""): string {
  if (Array.isArray(value)) return value.map((item, index) => retainedCopyText(item, `${label} ${index + 1}`)).join("\n");
  if (value && typeof value === "object") return Object.entries(value).map(([key, item]) => retainedCopyText(item, `${label ? `${label} / ` : ""}${key.replace(/([a-z])([A-Z])/g, "$1 $2")}`)).join("\n");
  return `${label}: ${value === null ? "None" : String(value ?? "")}`;
}

export function treatmentPageTitle(slide: TreatmentSlideRow, index = 0) {
  const coverTitle = [slide.content.titleTop, slide.content.titleAccent, slide.content.titleBottom].filter((value) => typeof value === "string" && value.trim()).join(" ");
  const closingTitle = typeof slide.content.closingHeading === "string" ? slide.content.closingHeading : "";
  return slide.heading?.trim() || coverTitle || closingTitle || slide.kicker?.trim() || `Page ${index + 1}`;
}

function summaryFor(treatment: TreatmentWithSlides): TreatmentVersionRow {
  return {
    id: treatment.id, version: treatment.version, title: treatment.title, status: treatment.status,
    createdAt: treatment.createdAt, updatedAt: treatment.updatedAt, createdBy: treatment.createdBy,
    files: treatment.files ?? [],
  };
}

const STATUS_ACTIONS: Partial<
  Record<TreatmentStatus, Array<{ next: TreatmentStatus; label: string }>>
> = {
  DRAFT: [{ next: "APPROVED", label: "Mark approved" }],
  SUBMITTED: [
    { next: "APPROVED", label: "Mark approved" },
    { next: "REVISION_REQUESTED", label: "Request revision" },
  ],
  REVISION_REQUESTED: [
    { next: "APPROVED", label: "Mark approved" },
    { next: "DRAFT", label: "Back to draft" },
  ],
  APPROVED: [{ next: "REVISION_REQUESTED", label: "Request revision" }],
};

const STATUS_PILL: Record<TreatmentStatus, { label: string }> = {
  DRAFT: { label: "Draft" },
  SUBMITTED: { label: "With client" },
  REVISION_REQUESTED: { label: "Revision requested" },
  APPROVED: { label: "Approved" },
  SUPERSEDED: { label: "Replaced" },
};

export default function TreatmentBuilderClient({
  tenantId, userId, projectId, projectTitle, projectClientName, projectBrief, initialTreatment, initialVersions, cornerLogoUrl,
  projectClosed = false,
}: Props) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const confirmationPending = useRef(false);
  const confirmDiscard = useCallback(async (message: string) => {
    if (confirmationPending.current) return false;
    confirmationPending.current = true;
    try {
      return await confirm({ title: "Discard unsaved changes?", message, confirmLabel: "Discard changes", cancelLabel: "Keep editing", destructive: true });
    } finally { confirmationPending.current = false; }
  }, [confirm]);
  const [treatment, setTreatment] = useState(initialTreatment);
  const currentTreatment = useRef(initialTreatment);
  const scopeFor = useCallback((next: TreatmentWithSlides | null): TreatmentDraftScope | null => tenantId && userId ? {
    tenantId, userId, projectId, treatmentId: next?.id ?? null, baseFingerprint: next?.fingerprint ?? null,
  } : null, [tenantId, userId, projectId]);
  const [initialRecovery] = useState<TreatmentDraftRecovery>(() => {
    const scope = scopeFor(initialTreatment);
    return scope ? treatmentDraftStore.read(scope) : { status: "none" };
  });
  const [draft, setDraft] = useState<TreatmentDraftSnapshot>(() => initialRecovery.status === "restored" ? initialRecovery.draft.snapshot : {
    ...initialDraftFor(initialTreatment), ...(initialRecovery.status === "conflict" ? { materialsOpen: true } : {}),
  });
  const draftRef = useRef(draft);
  const draftScope = useRef(scopeFor(initialTreatment));
  const [recoveryConflict, setRecoveryConflict] = useState<TreatmentDraftCopy | null>(initialRecovery.status === "conflict" ? initialRecovery.draft : null);
  const recoveryConflictRef = useRef(recoveryConflict);
  const discardedDraft = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const { view, activeSlot, showBlankEditor, materialsOpen, direction, sources, images, revision, revisionScope, detailsOpen } = draft;
  const [versions, setVersions] = useState(initialVersions);
  const [versionPending, setVersionPending] = useState(false);
  const [materialState, setMaterialState] = useState({ pending: false, errors: 0 });
  const [materialsSession, setMaterialsSession] = useState(0);
  const [manualDirty, setManualDirty] = useState(() => Object.values(draft.manualDrafts).some((page) => page.formDirty || page.metaDirty));
  const [busy, setBusy] = useState<GenerationScope | "image" | "clone" | "blank" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const refreshRequest = useRef(0);
  const [lastGeneration, setLastGeneration] = useState<GenerationScope | null>(null);
  const [lastImageAttempt, setLastImageAttempt] = useState<{ treatmentId: string; slotKey: string; input: TreatmentImage | File } | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [draggingImage, setDraggingImage] = useState(false);
  const request = useRef<SavedRequest | null>(null);
  const pageImageInput = useRef<HTMLInputElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const revisionInput = useRef<HTMLTextAreaElement>(null);
  const largerPreview = useRef<HTMLDialogElement>(null);
  const workArea = useRef<HTMLDivElement>(null);

  const rememberDraft = useCallback((next: TreatmentDraftSnapshot) => {
    const scope = draftScope.current;
    if (projectClosed || !scope || !mounted.current || discardedDraft.current || recoveryConflictRef.current) return;
    if (draftHasEdits(next, currentTreatment.current)) treatmentDraftStore.write(scope, next);
    else treatmentDraftStore.clear(scope);
  }, [projectClosed]);
  const updateDraft = useCallback((patch: Partial<TreatmentDraftSnapshot>) => {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    discardedDraft.current = false;
    // Persist inside the input handler, before React can unmount this page.
    rememberDraft(next);
    setDraft(next);
  }, [rememberDraft]);
  const setDraftField = <K extends keyof TreatmentDraftSnapshot>(key: K, next: TreatmentDraftSnapshot[K] | ((previous: TreatmentDraftSnapshot[K]) => TreatmentDraftSnapshot[K])) => {
    updateDraft({ [key]: typeof next === "function" ? next(draftRef.current[key]) : next });
  };
  const setView = (next: View) => setDraftField("view", next);
  const setActiveSlot = (next: string) => setDraftField("activeSlot", next);
  const setShowBlankEditor = (next: boolean) => setDraftField("showBlankEditor", next);
  const setMaterialsOpen = (next: boolean) => setDraftField("materialsOpen", next);
  const setDirection = (next: string) => setDraftField("direction", next);
  const setSources = (next: TreatmentSource[] | ((previous: TreatmentSource[]) => TreatmentSource[])) => setDraftField("sources", next);
  const setImages = (next: TreatmentImage[] | ((previous: TreatmentImage[]) => TreatmentImage[])) => setDraftField("images", next);
  const setRevision = (next: string) => setDraftField("revision", next);
  const setRevisionScope = (next: "page" | "deck") => setDraftField("revisionScope", next);
  const setDetailsOpen = (next: boolean) => setDraftField("detailsOpen", next);
  const handleManualDraftChange = useCallback((page: TreatmentManualDraft) => {
    const manualDrafts = { ...draftRef.current.manualDrafts, [page.slotKey]: page };
    updateDraft({ manualDrafts });
    setManualDirty(Object.values(manualDrafts).some((item) => item.formDirty || item.metaDirty));
  }, [updateDraft]);
  const discardDraft = useCallback(() => {
    discardedDraft.current = true;
    if (draftScope.current) treatmentDraftStore.clear(draftScope.current);
    if (recoveryConflictRef.current) treatmentDraftStore.clear(recoveryConflictRef.current.scope);
  }, []);

  const acceptTreatment = useCallback((next: TreatmentWithSlides, preserveInputs = true) => {
    if (!mounted.current) return;
    const previousScope = draftScope.current;
    const nextScope = scopeFor(next);
    if (nextScope && !next.fingerprint && previousScope?.treatmentId === next.id) nextScope.baseFingerprint = previousScope.baseFingerprint;
    if (previousScope && !recoveryConflictRef.current) treatmentDraftStore.clear(previousScope);
    draftScope.current = nextScope;
    currentTreatment.current = next;
    setTreatment(next);
    setFresh(Boolean(next.fingerprint));
    setVersions((previous) => [summaryFor(next), ...previous.filter((row) => row.id !== next.id)].sort((a, b) => b.version - a.version));
    if (preserveInputs) rememberDraft(draftRef.current);
  }, [rememberDraft, scopeFor]);

  const refreshTreatment = useCallback(async (id: string | null) => {
    const requestId = ++refreshRequest.current;
    const isCurrent = () => mounted.current && (currentTreatment.current?.id ?? null) === id && refreshRequest.current === requestId;
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides | null; versions?: TreatmentVersionRow[] }>(
        `/api/production/projects/${projectId}/treatment${id ? `/${id}` : ""}`,
        { method: "GET", cache: "no-store" },
        "The saved version could not be refreshed. Your inputs are still here. Try again.",
      );
      const saved = result.treatment;
      if (!id && (!Object.hasOwn(result, "treatment") || !Array.isArray(result.versions))) throw new Error("The saved treatment history could not be verified. Your inputs are still here. Try again.");
      if (!id && saved === null) {
        if (isCurrent()) {
          setVersions(result.versions!);
          setFresh(true);
          setError(null);
          setConflict(false);
        }
        return null;
      }
      if (!saved?.fingerprint || (id && saved.id !== id) || saved.projectId !== projectId) throw new Error("The saved version could not be verified. Your inputs are still here. Try again.");
      if (!isCurrent()) return saved;
      if (!id) setVersions(result.versions!);
      const previous = currentTreatment.current;
      if (saved.fingerprint !== previous?.fingerprint) {
        const retained = recoveryConflictRef.current ?? (draftScope.current && draftHasEdits(draftRef.current, previous)
          ? structuredClone({ scope: draftScope.current, snapshot: draftRef.current }) : null);
        // A fresh read may expose another editor's changes. Keep the old input
        // base intact until the producer explicitly restores or discards it.
        if (retained) treatmentDraftStore.write(retained.scope, retained.snapshot);
        recoveryConflictRef.current = retained;
        setRecoveryConflict(retained);
        acceptTreatment(saved, false);
        const nextDraft = {
          ...initialDraftFor(saved), activeSlot: draftRef.current.activeSlot, view: draftRef.current.view,
          detailsOpen: draftRef.current.detailsOpen, showBlankEditor: draftRef.current.showBlankEditor,
          materialsOpen: Boolean(retained) || (Boolean(previous) && draftRef.current.materialsOpen),
        };
        draftRef.current = nextDraft;
        setDraft(nextDraft);
        setManualDirty(false);
        if (!retained) rememberDraft(nextDraft);
        setSavedMessage(retained ? "" : "Latest saved version loaded.");
      } else {
        acceptTreatment(saved);
        if (draftHasEdits(draftRef.current, saved)) setSavedMessage("Unsaved edits restored from this tab. Save them when you are ready.");
      }
      setError(null);
      setConflict(false);
      return saved;
    } catch (caught) {
      if (isCurrent()) {
        setFresh(false);
        setConflict(true);
        setError(adminErrorMessage(caught, "The saved version could not be refreshed. Your inputs are still here. Try again."));
      }
      throw caught;
    } finally { if (mounted.current && refreshRequest.current === requestId) setRefreshing(false); }
  }, [acceptTreatment, projectId, rememberDraft]);

  useEffect(() => {
    const treatmentId = currentTreatment.current?.id ?? null;
    let active = true;
    // History can reconnect effects while retaining React state. Reset the
    // pending state before the fresh read settles or another input can run.
    void Promise.resolve().then(() => {
      if (active && mounted.current && (currentTreatment.current?.id ?? null) === treatmentId) { setFresh(false); setRefreshing(true); }
    });
    void refreshTreatment(treatmentId).catch(() => {});
    return () => { active = false; };
  }, [initialTreatment?.id, refreshTreatment]);

  const handleTreatmentUpdated = useCallback((next: TreatmentWithSlides) => {
    if (next.fingerprint && next.fingerprint !== currentTreatment.current?.fingerprint) {
      acceptTreatment(next);
      return;
    }
    // Share controls return partial data; only a new saved fingerprint can
    // advance the manual editor without another read.
    acceptTreatment({ ...next, fingerprint: undefined });
    setRefreshing(true);
    void refreshTreatment(next.id).catch(() => {});
  }, [acceptTreatment, refreshTreatment]);

  const handleSlideUpdated = useCallback((slide: TreatmentSlideRow, saved?: TreatmentWithSlides) => {
    if (saved) { acceptTreatment(saved); return; }
    const current = currentTreatment.current;
    if (!current) return;
    handleTreatmentUpdated({ ...current, fingerprint: undefined, slides: current.slides.map((row) => row.id === slide.id ? slide : row) });
  }, [acceptTreatment, handleTreatmentUpdated]);

  const handleManualConflict = useCallback(() => {
    setFresh(false);
    setConflict(true);
    setError("The saved treatment changed. Your edits are still here. Reload the saved version to review both copies before continuing.");
  }, []);

  const changedMaterials = direction !== (treatment?.agentContext?.direction ?? "") || JSON.stringify(sources) !== JSON.stringify(treatment?.agentContext?.sources ?? []) || JSON.stringify(images) !== JSON.stringify(treatment?.agentContext?.images ?? []);
  const unsavedInputs = manualDirty || changedMaterials || Boolean(revision) || materialState.pending || materialState.errors > 0 || Boolean(recoveryConflict);
  useEffect(() => {
    if (!unsavedInputs) return;
    const guard = createTreatmentNavigationGuard({
      navigationTarget: window, linkTarget: document,
      historyNavigation: (window as unknown as { navigation?: TreatmentHistoryNavigation }).navigation,
      currentHref: () => window.location.href,
      isDirty: () => unsavedInputs,
      confirm: () => confirmDiscard("Leave this treatment? Your unsaved page changes, instructions and added materials will be discarded. Your saved versions will stay unchanged."),
      onDiscard: discardDraft,
      onNavigationError: () => {
        discardedDraft.current = false;
        rememberDraft(draftRef.current);
        setError("The browser could not leave this page. Your unsaved edits are still here. Try again.");
      },
      navigateLink: (href) => {
        const destination = new URL(href);
        if (destination.origin === window.location.origin) router.push(`${destination.pathname}${destination.search}${destination.hash}`);
        else window.location.assign(href);
      },
    });
    const warn = (event: BeforeUnloadEvent) => {
      if (!guard.shouldWarnOnUnload()) return;
      event.preventDefault(); event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => { guard.dispose(); window.removeEventListener("beforeunload", warn); };
  }, [confirmDiscard, discardDraft, rememberDraft, router, unsavedInputs]);

  const canLeaveDetails = async () => {
    if (manualDirty && !await confirmDiscard("Discard unsaved page details? Your last saved page will stay unchanged.")) return false;
    setManualDirty(false);
    updateDraft({ detailsOpen: false, manualDrafts: {} });
    return true;
  };

  const canOpenVersion = async () => {
    if (unsavedInputs && !await confirmDiscard("Open another version? Unsaved instructions and added materials will be replaced. Your saved treatments stay unchanged.")) return false;
    return true;
  };

  const openVersion = (next: TreatmentWithSlides) => {
    discardDraft();
    acceptTreatment(next, false);
    const recovered = draftScope.current ? treatmentDraftStore.read(draftScope.current) : { status: "none" } as const;
    const retained = recovered.status === "conflict" ? recovered.draft : null;
    recoveryConflictRef.current = retained;
    setRecoveryConflict(retained);
    const nextDraft = recovered.status === "restored" ? recovered.draft.snapshot : {
      ...initialDraftFor(next), activeSlot: next.slides.find((slide) => slide.enabled)?.slotKey ?? next.slides[0]?.slotKey ?? "cover",
      ...(retained ? { materialsOpen: true } : {}),
    };
    updateDraft(nextDraft);
    setManualDirty(Object.values(nextDraft.manualDrafts).some((page) => page.formDirty || page.metaDirty));
    setSavedMessage("");
    setError(null);
    setConflict(false);
    request.current = null;
    setMaterialsSession((session) => session + 1);
    setLastImageAttempt(null);
  };

  const [statusPending, setStatusPending] = useState<TreatmentStatus | null>(null);
  const handleStatusChange = useCallback(async (next: TreatmentStatus) => {
    if (projectClosed || !treatment || manualDirty || !fresh || refreshing || recoveryConflict) return;
    setStatusPending(next);
    setLastGeneration(null);
    setLastImageAttempt(null);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatment.id}`,
        {
          method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "include",
          body: JSON.stringify({ status: next, baseFingerprint: treatment.fingerprint }),
        },
        "The treatment status could not be updated. Try again.",
      );
      handleTreatmentUpdated({ ...treatment, ...result.treatment, slides: result.treatment.slides ?? treatment.slides });
      toast.success(STATUS_PILL[next].label);
    } catch (caught) {
      setError(adminErrorMessage(caught, "The treatment status could not be updated. Try again."));
      if (caught instanceof AdminFetchError && caught.status === 409) handleManualConflict();
    } finally { setStatusPending(null); }
  }, [fresh, refreshing, recoveryConflict, handleManualConflict, handleTreatmentUpdated, manualDirty, projectClosed, projectId, treatment]);

  const headerStatus = treatment ? STATUS_PILL[treatment.status] : null;
  const statusActions = treatment ? STATUS_ACTIONS[treatment.status] ?? [] : [];
  const hasContent = hasDeckContent(treatment);
  const hasDeck = hasContent || showBlankEditor;
  const orderedSlides = [...(treatment?.slides ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const enabledSlides = orderedSlides.filter((slide) => slide.enabled);
  const selected = orderedSlides.find((slide) => slide.slotKey === activeSlot) ?? orderedSlides[0];
  const selectedIndex = selected ? enabledSlides.findIndex((slide) => slide.id === selected.id) : 0;
  const selectedTitle = selected ? treatmentPageTitle(selected, selectedIndex) : "";
  const isDraft = treatment?.status === "DRAFT";
  const locked = Boolean(busy || statusPending || materialState.pending || versionPending || recoveryConflict || refreshing || !fresh);
  const canBuild = direction.trim().length + sources.reduce((sum, source) => sum + source.text.trim().length, 0) >= 40;
  const canRestoreCopy = !recoveryConflict || Object.values(recoveryConflict.snapshot.manualDrafts).every((page) =>
    (!page.formDirty && !page.metaDirty) || (isDraft && treatment?.slides.some((slide) => slide.id === page.slideId && slide.slotKey === page.slotKey)));
  const restoreRetainedCopy = () => {
    const copy = recoveryConflictRef.current;
    if (!copy || !canRestoreCopy || !fresh || refreshing) return;
    const manualDrafts = Object.fromEntries(Object.entries(copy.snapshot.manualDrafts).flatMap(([slot, page]) => {
      const saved = treatment?.slides.find((slide) => slide.id === page.slideId && slide.slotKey === slot);
      return saved ? [[slot, { ...page, slideUpdatedAt: saved.updatedAt }]] : [];
    }));
    treatmentDraftStore.clear(copy.scope);
    recoveryConflictRef.current = null;
    setRecoveryConflict(null);
    updateDraft({ ...copy.snapshot, manualDrafts, materialsOpen: true, view: "workspace" });
    setManualDirty(Object.values(manualDrafts).some((page) => page.formDirty || page.metaDirty));
    setSavedMessage("Retained edits restored as unsaved work. Review them against the saved pages before saving.");
  };
  const discardRetainedCopy = async () => {
    const copy = recoveryConflictRef.current;
    if (!copy || !await confirmDiscard("Discard the retained unsaved copy from this tab? The current saved treatment will stay unchanged.")) return;
    treatmentDraftStore.clear(copy.scope);
    recoveryConflictRef.current = null;
    setRecoveryConflict(null);
    setSavedMessage("");
  };

  const generate = async (scope: GenerationScope) => {
    if (projectClosed || locked) return;
    setError(null);
    setConflict(false);
    if (manualDirty) { setError("Save or discard the open page details before asking for a revision."); return; }
    if (materialState.errors) { setError("Retry or remove the files that could not be read before building your treatment."); return; }
    if (treatment && !fresh) { setError("Refresh the saved version before continuing. Your instructions and materials will stay here."); setConflict(true); return; }
    const instruction = scope === "build" ? direction.trim() || "Build a complete treatment from the supplied brief and references." : revision.trim();
    if (scope === "build" && !canBuild) { setError("Add a brief or describe the film in at least 40 characters."); return; }
    if (scope !== "build" && !instruction) { revisionInput.current?.focus(); return; }
    const payload: RequestPayload = {
      mode: scope === "build" ? "build" : "revise",
      direction: instruction, sources, images,
      ...(scope !== "page" ? { briefDirection: direction } : {}),
      ...(treatment ? { baseTreatmentId: treatment.id, baseFingerprint: treatment.fingerprint } : {}),
      ...(scope === "page" && selected ? { slotKey: selected.slotKey as TreatmentAgentRequest["slotKey"] } : {}),
    };
    request.current = treatmentRequestFor(payload, request.current);
    setLastGeneration(scope);
    setLastImageAttempt(null);
    setBusy(scope);
    setSavedMessage("");
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/generate`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.current.request) },
        "The treatment could not be built. Your materials and instructions are still here. Try again.",
      );
      acceptTreatment(result.treatment);
      if (scope !== "page") setDirection(result.treatment.agentContext?.direction ?? direction);
      setSources(result.treatment.agentContext?.sources ?? sources);
      setImages(result.treatment.agentContext?.images ?? images);
      setRevision("");
      setDetailsOpen(false);
      setManualDirty(false);
      updateDraft({ manualDrafts: {} });
      setMaterialsOpen(false);
      setShowBlankEditor(false);
      setView("workspace");
      if (scope !== "page") setActiveSlot(result.treatment.slides.find((slide) => slide.enabled)?.slotKey ?? "cover");
      setSavedMessage(`Version ${result.treatment.version} saved. ${scope === "page" ? "Your other pages are unchanged." : "Review the pages and the notes below."}`);
      request.current = null;
      requestAnimationFrame(() => {
        workArea.current?.scrollIntoView({ block: "start", behavior: "auto" });
        pageHeading.current?.focus({ preventScroll: true });
      });
    } catch (caught) {
      setError(adminErrorMessage(caught, "The treatment could not be built. Your materials and instructions are still here. Try again."));
      if (caught instanceof AdminFetchError && caught.status === 409) { setConflict(true); setFresh(false); }
    } finally { setBusy(null); }
  };

  const makeDraft = async () => {
    if (projectClosed || !treatment || locked || !fresh || !await canLeaveDetails()) return;
    setBusy("clone"); setError(null); setLastGeneration(null); setLastImageAttempt(null);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseTreatmentId: treatment.id, baseFingerprint: treatment.fingerprint }) },
        "A new draft could not be created. Your saved version is unchanged. Try again.",
      );
      acceptTreatment(result.treatment);
      setView("workspace");
      setSavedMessage(`Version ${result.treatment.version} is a new draft. The earlier version is unchanged.`);
    } catch (caught) {
      setError(adminErrorMessage(caught, "A new draft could not be created. Try again."));
      if (caught instanceof AdminFetchError && caught.status === 409) { setConflict(true); setFresh(false); }
    } finally { setBusy(null); }
  };

  const startBlank = async () => {
    if (projectClosed || locked) return;
    if (treatment) { setShowBlankEditor(true); setMaterialsOpen(false); setDetailsOpen(isDraft); return; }
    setBusy("blank"); setError(null); setLastGeneration(null); setLastImageAttempt(null);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `${projectTitle} treatment`, clientName: projectClientName }) },
        "A blank draft could not be created. Try again.",
      );
      acceptTreatment(result.treatment);
      setActiveSlot(result.treatment.slides[0]?.slotKey ?? "cover");
      setShowBlankEditor(true); setMaterialsOpen(false); setDetailsOpen(true);
    } catch (caught) { setError(adminErrorMessage(caught, "A blank draft could not be created. Try again.")); }
    finally { setBusy(null); }
  };

  const setPageImage = async (imageOrFile: TreatmentImage | File) => {
    if (projectClosed || !treatment || !selected || locked) return;
    if (!isDraft) { setError("Make a new draft before changing the page image."); return; }
    if (manualDirty) { setError("Save or discard your page details before changing the image."); return; }
    setLastGeneration(null);
    setLastImageAttempt({ treatmentId: treatment.id, slotKey: selected.slotKey, input: imageOrFile });
    const isFile = imageOrFile instanceof File;
    const savedImages = treatment.agentContext?.images ?? [];
    const newToSaved = isFile || !savedImages.some((image) => image.key === imageOrFile.key);
    const newToMaterials = isFile || !images.some((image) => image.key === imageOrFile.key);
    if ((newToSaved && savedImages.length >= 8) || (newToMaterials && images.length >= 8)) {
      setError("All 8 reference slots are used. Choose an existing image from Sources & direction, or remove a reference and build a new version before adding another.");
      return;
    }
    setBusy("image"); setError(null); setConflict(false);
    let imageSaved = false;
    try {
      const image = imageOrFile instanceof File ? await uploadTreatmentImage(projectId, imageOrFile) : imageOrFile;
      setLastImageAttempt({ treatmentId: treatment.id, slotKey: selected.slotKey, input: image });
      const result = await adminJson<{ slide: TreatmentSlideRow; treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatment.id}/slides/${selected.slotKey}`,
        { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseFingerprint: treatment.fingerprint, backgroundImageUrl: treatmentImageUrl(projectId, image.key), referenceImage: image }) },
        "The page image could not be saved. Try again.",
      );
      imageSaved = true;
      const saved = result.treatment;
      acceptTreatment(saved);
      const savedImage = saved.agentContext?.images.find((reference) => reference.key === image.key);
      if (!savedImage) throw new Error("The saved image reference could not be confirmed. Reload this saved version before continuing.");
      setImages((previous) => previous.some((reference) => reference.key === savedImage.key)
        ? previous.map((reference) => reference.key === savedImage.key ? savedImage : reference)
        : [...previous, savedImage]);
      setSavedMessage(`Image saved on “${selectedTitle}”.`);
      setLastImageAttempt(null);
    } catch (caught) {
      setError(imageSaved ? "The image was saved, but its saved reference could not be refreshed. Reload the saved version before continuing."
        : caught instanceof AdminFetchError ? adminErrorMessage(caught)
          : caught instanceof Error ? caught.message : "The image could not be saved. Try again.");
      if (imageSaved || (caught instanceof AdminFetchError && caught.status === 409)) { setFresh(false); setConflict(true); }
    } finally { setBusy(null); }
  };

  const reloadSavedVersion = async () => {
    setFresh(false);
    setRefreshing(true);
    try {
      const saved = await refreshTreatment(treatment?.id ?? null);
      if (saved && lastImageAttempt && !(lastImageAttempt.input instanceof File)) {
        const key = lastImageAttempt.input.key;
        const savedImage = saved.agentContext?.images.find((image) => image.key === key);
        if (savedImage) setImages((previous) => previous.some((image) => image.key === key)
          ? previous.map((image) => image.key === key ? savedImage : image)
          : [...previous, savedImage]);
      }
      setError(null); setConflict(false); setLastImageAttempt(null);
      if (!recoveryConflictRef.current) setSavedMessage(saved ? `Version ${saved.version} reloaded. Your unsent instructions and materials are still here.` : "Your saved treatments are checked. Your unsent instructions and materials are still here.");
      request.current = null;
    } catch (caught) { setError(adminErrorMessage(caught, "The saved version could not be refreshed. Try again.")); }
  };

  const changeView = async (next: View) => { if (!locked && next !== view && await canLeaveDetails()) { setView(next); setError(null); } };
  const choosePage = async (slotKey: string) => {
    if (locked || slotKey === selected?.slotKey) return;
    if ((manualDirty || revision.trim()) && !await confirmDiscard("Discard this page’s unsaved details and unsent instruction? Your saved pages will stay unchanged.")) return;
    setManualDirty(false); setDetailsOpen(false);
    updateDraft({ manualDrafts: {} });
    setRevision(""); setRevisionScope("page"); setActiveSlot(slotKey); setError(null); setLastImageAttempt(null);
  };
  const reviewNotes = treatment?.agentContext?.reviewNotes ?? [];

  return (
    <AdminPaperPage width="table" className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Treatment Agent</p>
          <h1 className={styles.title}>{treatment?.title ?? projectTitle}</h1>
          <div className={styles.meta}>
            {headerStatus ? <span className={styles.status}>{headerStatus.label}</span> : <span>Start with your brief and references</span>}
            {treatment ? <span>Version {treatment.version} · Saved {new Date(treatment.updatedAt).toLocaleDateString()}</span> : null}
            <span role="status" aria-live="polite">{savedMessage}</span>
          </div>
          {manualDirty ? <p role="status" className={styles.help}>Unsaved page changes. Save them before leaving this page.</p> : null}
        </div>
        {treatment ? (
          <nav aria-label="Treatment views" className={styles.actions}>
            <button type="button" className={styles.button} aria-pressed={view === "workspace"} disabled={locked} onClick={() => changeView("workspace")}>{projectClosed ? "View pages" : "Build & revise"}</button>
            <button type="button" className={styles.button} aria-pressed={view === "versions"} disabled={locked} onClick={() => changeView("versions")}>Versions ({versions.length})</button>
            {projectClosed ? null : <button type="button" className={styles.button} aria-pressed={view === "share"} disabled={locked} onClick={() => changeView("share")}>Share</button>}
          </nav>
        ) : null}
      </header>

      {recoveryConflict ? <div role="alert" className={styles.notice}>
        <p>The saved treatment changed while you were away. Your unsaved copy is still available in this tab and has not been applied.</p>
        <details><summary>Inspect retained unsaved copy</summary><textarea aria-label="Retained unsaved treatment copy" className={styles.input} rows={12} readOnly value={retainedCopyText({
          brief: recoveryConflict.snapshot.direction, revision: recoveryConflict.snapshot.revision,
          sources: recoveryConflict.snapshot.sources, images: recoveryConflict.snapshot.images.map((image) => image.name),
          pages: Object.fromEntries(Object.entries(recoveryConflict.snapshot.manualDrafts).map(([slot, page]) => [slot, { ...page.form, credits: page.metadata }])),
        })} /></details>
        {!canRestoreCopy ? <p>This version can no longer accept those page edits. You can copy the retained text above into a new draft.</p> : null}
        <div className={styles.actions}><button type="button" className={styles.button} disabled={!canRestoreCopy || !fresh || refreshing} onClick={restoreRetainedCopy}>Restore as unsaved edits</button><button type="button" className={styles.quiet} disabled={refreshing} onClick={() => void discardRetainedCopy()}>Discard retained copy</button></div>
      </div> : null}
      {error ? (
        <div role="alert" className={styles.errorBox}>
          <p>{error}</p>
          <div className={styles.actions}>
            {conflict ? <button type="button" className={styles.button} disabled={refreshing || Boolean(busy || statusPending || versionPending)} onClick={() => void reloadSavedVersion()}>{treatment ? "Reload saved version" : "Retry saved treatment check"}</button> : lastImageAttempt && lastImageAttempt.treatmentId === treatment?.id && lastImageAttempt.slotKey === selected?.slotKey ? <button type="button" className={styles.button} disabled={locked} onClick={() => void setPageImage(lastImageAttempt.input)}>Retry image</button> : lastGeneration ? <button type="button" className={styles.button} disabled={locked} onClick={() => void generate(lastGeneration)}>Retry {lastGeneration === "build" ? "build" : "revision"}</button> : null}
          </div>
        </div>
      ) : null}
      {refreshing ? <p role="status" className={styles.notice}>Checking the latest saved treatment. Your unsaved inputs are still here.</p> : null}
      {busy ? <div aria-live="polite" aria-atomic="true"><p className={styles.notice}>{busy === "image" ? "Preparing and saving your page image…" : busy === "clone" ? "Copying this version into a new draft…" : busy === "blank" ? "Creating your draft…" : "The Treatment Agent is composing your pages. Your materials will stay here until the new version is saved."}</p></div> : null}

      <div className={styles.workspaceBody} hidden={view !== "workspace"}>
          {hasDeck ? (
            <div className={styles.actions}>
              {projectClosed ? null : <button type="button" className={styles.button} aria-expanded={materialsOpen} aria-controls="treatment-materials" disabled={locked} onClick={() => setMaterialsOpen(!materialsOpen)}>Sources & direction ({sources.length + images.length})</button>}
              <button type="button" className={styles.button} disabled={locked || !hasContent || !enabledSlides.length} onClick={() => changeView("review")}>Review whole treatment</button>
            </div>
          ) : null}
          <section id="treatment-materials" className={styles.panel} hidden={projectClosed ? hasDeck : (hasDeck && !materialsOpen)}>
            {projectClosed ? (
              treatment?.files?.length ? (
                <>
                  <h2 className={styles.panelHeading}>Previously attached to this version</h2>
                  <div className={styles.legacyFiles}>{treatment.files.map((file) => <a key={file.id} href={file.fileUrl} target="_blank" rel="noopener noreferrer">{file.fileName}</a>)}</div>
                </>
              ) : (
                <p className={styles.notice}>This job closed with no treatment. Reopen it to start one.</p>
              )
            ) : (
              <>
                <h2 className={styles.panelHeading}>{hasDeck ? "Your brief and references" : "Start with what you have"}</h2>
                <p className={styles.help}>Drop your brief, notes and visual references. Describe the film you want to make. The Treatment Agent will build a complete draft for you to review and change page by page.</p>
                <div className={styles.intakeGrid}>
                  <TreatmentMaterials
                    key={materialsSession} projectId={projectId} sources={sources} images={images} disabled={Boolean(busy || statusPending || versionPending || recoveryConflict || refreshing || !fresh)}
                    onSourceAdded={(source) => setSources((previous) => [...previous, source])}
                    onImageAdded={(image) => setImages((previous) => [...previous, image])}
                    onSourceRemoved={(id) => setSources((previous) => previous.filter((source) => source.id !== id))}
                    onImageRemoved={(id) => setImages((previous) => previous.filter((image) => image.id !== id))}
                    onStateChange={setMaterialState}
                    onImageSelected={hasDeck && isDraft ? (image) => void setPageImage(image) : undefined}
                  />
                  <div>
                    <label className={styles.field} htmlFor="treatment-direction">Describe the film</label>
                    <textarea id="treatment-direction" className={styles.input} rows={7} maxLength={6000} value={direction} disabled={Boolean(busy || versionPending || recoveryConflict || refreshing || !fresh)} onChange={(event) => setDirection(event.target.value)} placeholder="Who is this for? What should the audience feel or understand? Add the idea, tone, must-have moments and anything to avoid." />
                    <p className={styles.help}>A rough brief is enough. You can add more detail after you see the first draft.</p>
                    {projectBrief && !sources.some((source) => source.name === "Project brief") ? <button type="button" className={styles.quiet} disabled={locked || sources.length >= 12 || sources.reduce((sum, source) => sum + source.text.length, 0) + Math.min(projectBrief.length, 32000) > 120000} onClick={() => setSources((previous) => [...previous, { id: crypto.randomUUID(), name: "Project brief", text: projectBrief.slice(0, 32000), warnings: projectBrief.length > 32000 ? ["The project brief was shortened to 32,000 characters. Add any important later sections as notes."] : [] }])}>Use project brief</button> : null}
                  </div>
                </div>
                <div className={styles.buildFooter}>
                  <button type="button" className={styles.primary} disabled={locked || !canBuild || materialState.errors > 0 || (Boolean(treatment) && !fresh)} onClick={() => void generate("build")}>{busy === "build" ? "Building treatment…" : hasDeck ? "Build a new treatment" : "Build treatment"}</button>
                  <p className={styles.help}>{materialState.pending ? "Wait for your files to finish reading." : materialState.errors ? "Retry or remove the files that could not be read." : hasDeck || treatment ? "Saves a new draft. Your previous versions stay available." : "Creates a saved draft. Review its facts and creative choices before sharing."}</p>
                </div>
                {!hasDeck && (!treatment || treatment.slides.length > 0) ? <button type="button" className={styles.quiet} disabled={locked} onClick={() => void startBlank()}>{treatment ? "Edit the existing pages yourself" : "Start with a blank draft instead"}</button> : null}
                {!hasDeck && treatment?.files?.length ? <div className={styles.legacyFiles}><strong>Previously attached to this version</strong>{treatment.files.map((file) => <a key={file.id} href={file.fileUrl} target="_blank" rel="noopener noreferrer">{file.fileName}</a>)}</div> : null}
              </>
            )}
          </section>

          {hasDeck && treatment && selected ? (
            <>
              {reviewNotes.length ? <details className={styles.reviewNotes}><summary>{reviewNotes.length} {reviewNotes.length === 1 ? "thing" : "things"} to review before sharing</summary><ul>{reviewNotes.map((note, index) => <li key={index}>{note}</li>)}</ul></details> : null}
              {!isDraft && !projectClosed ? <div className={styles.notice}><p>You are viewing {headerStatus?.label.toLowerCase()} version {treatment.version}. Create a draft to edit its words or images. Agent revisions also save a new version.</p><div className={styles.actions}><button type="button" className={styles.button} disabled={locked || !fresh} onClick={() => void makeDraft()}>Make a new draft</button></div></div> : null}
              <div ref={workArea} className={styles.workArea}>
                <aside className={styles.pageRail} aria-label="Treatment pages">
                  <h2 className={styles.pageRailTitle}>Your pages · {enabledSlides.length} in the deck</h2>
                  <ol className={styles.pageList}>{enabledSlides.map((slide, index) => <li key={slide.id}><button type="button" className={styles.pageButton} aria-current={selected.id === slide.id ? "page" : undefined} disabled={locked} onClick={() => choosePage(slide.slotKey)}><span className={styles.pageNumber}>{String(index + 1).padStart(2, "0")}</span><span className={styles.pageName}>{treatmentPageTitle(slide, index)}</span></button></li>)}</ol>
                  {orderedSlides.some((slide) => !slide.enabled) ? <details className={styles.unusedPages}><summary>Unused pages ({orderedSlides.length - enabledSlides.length})</summary><ul>{orderedSlides.filter((slide) => !slide.enabled).map((slide) => <li key={slide.id}><button type="button" className={styles.pageButton} disabled={locked} aria-current={selected.id === slide.id ? "page" : undefined} onClick={() => choosePage(slide.slotKey)}>{slide.heading?.trim() || slide.kicker?.trim() || "Unused page"}</button></li>)}</ul></details> : null}
                </aside>
                <section className={styles.pageWork} aria-label="Selected treatment page">
                  <div className={styles.pageToolbar}>
                    <h2 ref={pageHeading} tabIndex={-1} className={styles.pageCaption}>{selectedTitle}</h2>
                    {selected.enabled ? <button type="button" className={styles.quiet} onClick={() => largerPreview.current?.showModal()}>View larger</button> : null}
                    {isDraft && !projectClosed ? <div className={styles.actions}><button type="button" className={styles.quiet} disabled={locked || manualDirty} onClick={() => pageImageInput.current?.click()}>Add page image</button><button type="button" className={styles.button} disabled={locked} aria-expanded={detailsOpen} aria-controls="treatment-page-details" onClick={async () => { if (detailsOpen) { await canLeaveDetails(); } else setDetailsOpen(true); }}>Edit details</button></div> : null}
                  </div>
                  {manualDirty ? <p role="status" className={styles.help}>Unsaved page changes. Save them before leaving this page.</p> : null}
                  <input ref={pageImageInput} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose an image for this page" tabIndex={-1} className={styles.fileInput} disabled={locked || !isDraft || manualDirty || projectClosed} onChange={(event) => { const file = event.target.files?.[0]; if (file) void setPageImage(file); event.target.value = ""; }} />
                  {selected.enabled ? <div className={styles.pageDrop} data-dragging={draggingImage} onDragOver={(event) => { event.preventDefault(); if (isDraft && !locked && !manualDirty && !projectClosed) setDraggingImage(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDraggingImage(false); }} onDrop={(event) => {
                    event.preventDefault(); setDraggingImage(false);
                    if (projectClosed) return;
                    const imageId = event.dataTransfer.getData(TREATMENT_IMAGE_DRAG_TYPE);
                    const image = images.find((item) => item.id === imageId);
                    if (image) { void setPageImage(image); return; }
                    const files = Array.from(event.dataTransfer.files);
                    if (files.length !== 1 || !isTreatmentImage(files[0])) { setError("Drop one JPEG, PNG or WebP image on a page. Add documents under Sources & direction."); return; }
                    void setPageImage(files[0]);
                  }}><TreatmentCanvas treatment={treatment} slotKey={selected.slotKey} cornerLogoUrl={cornerLogoUrl} />{draggingImage ? <div className={styles.dropPrompt}>Drop to replace this page’s image</div> : null}</div> : <p className={styles.notice}>This page is hidden from the deck. Open Edit details and turn on Show in deck to include it.</p>}
                  {isDraft && !detailsOpen && !projectClosed ? <p className={styles.help}>Drop an image onto this page to replace its background. Use Edit details to adjust framing or words.</p> : null}
                  {detailsOpen && isDraft && !recoveryConflict && !projectClosed ? <div id="treatment-page-details" className={styles.manualEditor}><SlideEditor key={`${selected.id}:${selected.updatedAt}:${treatment.fingerprint}`} projectId={projectId} treatmentId={treatment.id} treatment={treatment} slide={selected} initialDraft={draft.manualDrafts[selected.slotKey]} onDraftChange={handleManualDraftChange} onSlideUpdated={handleSlideUpdated} onTreatmentUpdated={handleTreatmentUpdated} onDirtyChange={setManualDirty} disabled={locked} onConflict={handleManualConflict} /></div> : null}
                  {projectClosed ? null : (
                    <div className={styles.revision}>
                      <label className={styles.field} htmlFor="treatment-revision">{revisionScope === "page" ? "What would you change on this page?" : "What should change across the treatment?"}</label>
                      <textarea ref={revisionInput} id="treatment-revision" className={styles.input} rows={3} maxLength={6000} value={revision} disabled={locked} onChange={(event) => setRevision(event.target.value)} placeholder={revisionScope === "page" ? "For example: Make this shorter and more visual. Keep the opening line and the image." : "For example: Make the whole treatment quieter and more observational. Keep the supplied facts."} />
                      <div className={styles.revisionFooter}><button type="button" className={styles.primary} disabled={locked || !revision.trim() || !fresh || materialState.errors > 0 || manualDirty} onClick={() => void generate(revisionScope)}>{busy === "page" || busy === "deck" ? "Revising…" : revisionScope === "page" ? "Revise this page" : "Revise whole treatment"}</button><p className={styles.help}>{revisionScope === "page" ? "Saves a new version. Other pages stay unchanged." : "Saves a new version with changes across the deck."}</p></div>
                      <button type="button" className={styles.quiet} disabled={locked} onClick={() => setRevisionScope(revisionScope === "page" ? "deck" : "page")}>{revisionScope === "page" ? "Change the whole treatment instead" : "Change only this page instead"}</button>
                    </div>
                  )}
                </section>
              </div>
            </>
          ) : null}
      </div>

      {view === "review" && treatment ? <section className={styles.reviewDeck} aria-label="Review whole treatment">{reviewNotes.length ? <details className={styles.reviewNotes}><summary>{reviewNotes.length} {reviewNotes.length === 1 ? "thing" : "things"} to review before sharing</summary><ul>{reviewNotes.map((note, index) => <li key={index}>{note}</li>)}</ul></details> : null}<div className={styles.pageToolbar}><div><h2 className={styles.panelHeading}>Review version {treatment.version}</h2><p className={styles.help}>{enabledSlides.length} pages. Check the words, image crops and details before sharing. Print uses these saved pages.</p></div><TreatmentPrint treatment={treatment} cornerLogoUrl={cornerLogoUrl} /></div>{enabledSlides.map((slide, index) => <div key={slide.id} className={styles.reviewPage}><div className={styles.reviewPageHeader}><h2>{index + 1}. {treatmentPageTitle(slide, index)}</h2>{projectClosed ? null : <button type="button" className={styles.quiet} onClick={() => { setActiveSlot(slide.slotKey); setView("workspace"); }}>Revise page</button>}</div><TreatmentCanvas treatment={treatment} slotKey={slide.slotKey} cornerLogoUrl={cornerLogoUrl} /></div>)}</section> : null}

      {treatment && selected?.enabled ? <dialog ref={largerPreview} className={styles.previewDialog} aria-label={`Larger preview: ${selectedTitle}`}><div className={styles.pageToolbar}><h2 className={styles.panelHeading}>{selectedTitle}</h2><button type="button" className={styles.button} onClick={() => largerPreview.current?.close()}>Close preview</button></div><TreatmentCanvas treatment={treatment} slotKey={selected.slotKey} cornerLogoUrl={cornerLogoUrl} /></dialog> : null}

      {view === "versions" && treatment ? <VersionsPanel projectId={projectId} versions={versions} activeTreatmentId={treatment.id} activeFingerprint={fresh ? treatment.fingerprint : undefined} disabled={locked} allowClone={!projectClosed} onBusyChange={setVersionPending} onBeforeOpen={canOpenVersion} onOpened={openVersion} onCloned={(next) => { openVersion(next); setSavedMessage(`Version ${next.version} copied into a new draft.`); }} /> : null}

      {view === "share" && treatment && !projectClosed ? <div className={styles.sharePanel}>
        <div className={styles.notice}>
          <p>{treatment.status === "SUPERSEDED" ? `Version ${treatment.version} is historical and cannot be emailed. Make a new draft to send these pages again.` : "Review the saved treatment before emailing it to the project client."}</p>
          <div className={styles.actions}>
            <button type="button" className={styles.button} disabled={!enabledSlides.length || !hasContent} onClick={() => setView("review")}>Review whole treatment</button>
            {treatment.status === "SUPERSEDED" ? <button type="button" className={styles.button} disabled={locked || !fresh} onClick={() => void makeDraft()}>Make a new draft</button> : null}
          </div>
        </div>
        {treatment.status !== "SUPERSEDED" ? <><ShareControls projectId={projectId} treatment={treatment} onTreatmentUpdated={handleTreatmentUpdated} /><section className={styles.panel}><h2 className={styles.panelHeading}>Record the client’s decision</h2><p className={styles.help}>Use these after the client gives you their decision. Current status: {headerStatus?.label}.</p><div className={styles.actions}>{statusActions.map((action) => <button key={action.next} type="button" className={styles.button} onClick={() => void handleStatusChange(action.next)} disabled={statusPending !== null || locked || manualDirty}>{statusPending === action.next ? "Saving…" : action.label}</button>)}</div></section></> : null}
      </div> : null}
      {ConfirmDialogEl}
    </AdminPaperPage>
  );
}
