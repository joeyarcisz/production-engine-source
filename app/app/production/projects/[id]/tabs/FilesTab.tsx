"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import FileUpload from "@/components/admin/FileUpload";
import FileShareControls from "./FileShareControls";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { formatAdminDate } from "@/lib/dates";
import { loadFailureMessage } from "@/lib/failure-honesty";
import {
  clearProposalFileDirective,
  collectProposalAssetReferences,
  findProposalSourceFile,
  readProposalFileDirective,
} from "@/lib/project-proposal-artifacts";
import {
  FILE_UPLOAD_ACCEPT,
  MAX_FILE_SIZE_MB,
  PROJECT_FILE_CATEGORIES,
} from "@/lib/portal-types";
import type { ProjectFile } from "@/lib/portal-types";
import { toast } from "sonner";

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  PROJECT_FILE_CATEGORIES.map((c) => [c.value, c.label]),
);

const CATEGORY_VALUES = new Set<string>(
  PROJECT_FILE_CATEGORIES.map((c) => c.value),
);

/** Milliseconds before the first confirmation read. The blob provider calls
 * onUploadCompleted out of band, so the row does not exist the instant the
 * transfer resolves. This delay is an optimisation, never a guarantee: an
 * unconfirmed transfer stays on screen as unconfirmed until a read proves it. */
const CONFIRMATION_DELAY_MS = 1500;

/** A transfer that reached storage but has no confirmed row in this project yet.
 * Carries the category and notes as they were when the upload started, so a
 * newer draft cannot be mistaken for the metadata that was actually submitted. */
interface PendingTransfer {
  projectId: string;
  url: string;
  fileName: string;
  category: string;
  notes: string;
}

/** The list endpoint is a trust boundary. A row that is not a project file for
 * THIS project cannot be rendered, and cannot be quietly dropped either: a
 * partial list is indistinguishable from a shorter one. The whole payload is
 * refused so the read is reported as failed rather than as fewer files. */
function isProjectFile(value: unknown, projectId: string): value is ProjectFile {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    row.id.length > 0 &&
    row.projectId === projectId &&
    typeof row.category === "string" &&
    CATEGORY_VALUES.has(row.category) &&
    typeof row.fileName === "string" &&
    row.fileName.length > 0 &&
    typeof row.fileType === "string" &&
    typeof row.blobUrl === "string" &&
    row.blobUrl.length > 0 &&
    typeof row.fileSize === "number" &&
    Number.isFinite(row.fileSize) &&
    (row.uploadedBy === "producer" || row.uploadedBy === "client") &&
    typeof row.uploadedByName === "string" &&
    (row.notes === null || typeof row.notes === "string") &&
    typeof row.createdAt === "string"
  );
}

function formatDate(iso: string) {
  return formatAdminDate(iso);
}

function formatFileSize(bytes: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function defaultProposalAssetPath(fileName: string) {
  const cleaned = fileName.replace(/\\/g, "/").split("/").pop()?.trim();
  return `assets/${cleaned || "asset"}`;
}

function isHtmlFile(file: ProjectFile) {
  const fileType = file.fileType.toLowerCase();
  const fileName = file.fileName.toLowerCase();
  return (
    fileType.includes("text/html") ||
    fileType.includes("application/xhtml") ||
    fileName.endsWith(".html") ||
    fileName.endsWith(".htm")
  );
}

export interface FilesTabProps {
  projectId: string;
}

export default function FilesTab({ projectId }: FilesTabProps) {
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [category, setCategory] = useState<string>("OTHER");
  const [notes, setNotes] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [proposalUpdating, setProposalUpdating] = useState<string | null>(null);
  const [assetEditorFileId, setAssetEditorFileId] = useState<string | null>(
    null,
  );
  const [assetPath, setAssetPath] = useState("");
  const [pendingTransfer, setPendingTransfer] = useState<PendingTransfer | null>(
    null,
  );
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  /** The load that belongs to the project on screen. `inFlight` makes reads
   * singleflight so an automatic confirmation and a producer's refresh cannot
   * race; the ref identity makes every completion checkable, so a read that
   * outlives its project or its component writes nothing. */
  const loadScopeRef = useRef<{ projectId: string; inFlight: boolean } | null>(
    null,
  );
  const pendingRef = useRef<PendingTransfer | null>(null);
  const draftRef = useRef({ category: "OTHER", notes: "" });

  useEffect(() => {
    draftRef.current = { category, notes };
  }, [category, notes]);

  const applyPending = useCallback((next: PendingTransfer | null) => {
    pendingRef.current = next;
    setPendingTransfer(next);
  }, []);

  const loadFiles = useCallback(async () => {
    const scope = loadScopeRef.current;
    if (!scope || scope.projectId !== projectId || scope.inFlight) return;
    scope.inFlight = true;
    setLoading(true);

    try {
      const res = await fetch(`/api/production/projects/${projectId}/files`, {
        credentials: "include",
      });
      const data = await res.json();
      if (loadScopeRef.current !== scope) return;
      if (
        !res.ok ||
        !Array.isArray(data) ||
        !data.every((row) => isProjectFile(row, projectId))
      ) {
        throw new Error("Failed to load files");
      }

      const rows = data as ProjectFile[];
      setFiles(rows);
      setLoadError(null);

      // The transfer is confirmed only by its own blob URL coming back on a
      // row of this project. A same-named file is a different file, and the
      // provider appends a random suffix to the stored name, so the name
      // proves nothing either way.
      const pending = pendingRef.current;
      if (
        pending &&
        pending.projectId === projectId &&
        rows.some((row) => row.blobUrl === pending.url)
      ) {
        applyPending(null);
        // Clear the form only when it still holds what was submitted. A
        // producer who started a second file while the first confirmed keeps
        // their newer draft.
        const draft = draftRef.current;
        if (
          draft.category === pending.category &&
          draft.notes === pending.notes
        ) {
          setShowUploadForm(false);
          setCategory("OTHER");
          setNotes("");
        }
      }
    } catch (error) {
      if (loadScopeRef.current !== scope) return;
      // Previously loaded files stay on screen: a failed refresh has not
      // emptied the project, and the notice below says which one this is.
      setLoadError(loadFailureMessage(error, "files"));
    } finally {
      if (loadScopeRef.current === scope) {
        scope.inFlight = false;
        setLoading(false);
      }
    }
  }, [applyPending, projectId]);

  useEffect(() => {
    const scope = { projectId, inFlight: false };
    loadScopeRef.current = scope;
    setFiles([]);
    setLoadError(null);
    setLoading(true);
    setShowUploadForm(false);
    setCategory("OTHER");
    setNotes("");
    applyPending(null);
    void loadFiles();
    return () => {
      if (loadScopeRef.current === scope) loadScopeRef.current = null;
    };
  }, [applyPending, loadFiles, projectId]);

  const handleUploadComplete = useCallback(
    (result: { url: string; fileName: string }) => {
      // The receipt is recorded before anything is claimed about the project.
      // An obsolete callback, from an unmounted tab or the project the
      // producer just left, records nothing and schedules nothing.
      const scope = loadScopeRef.current;
      if (!scope || scope.projectId !== projectId) return;
      applyPending({
        projectId,
        url: result.url,
        fileName: result.fileName,
        category,
        notes,
      });
      // The provider writes the row through onUploadCompleted out of band, so
      // give it a moment before the first read. This is the only automatic
      // read; if it does not find the row, the transfer stays visibly
      // unconfirmed and the producer refreshes.
      setTimeout(() => {
        const later = loadScopeRef.current;
        if (!later || later.projectId !== projectId) return;
        void loadFiles();
      }, CONFIRMATION_DELAY_MS);
    },
    [applyPending, category, loadFiles, notes, projectId],
  );

  const handleDelete = useCallback(
    async (fileId: string) => {
      if (
        !(await confirm({
          message: "Delete this file? This cannot be undone.",
          destructive: true,
        }))
      )
        return;
      setDeleting(fileId);
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/files/${fileId}`,
          { method: "DELETE", credentials: "include" },
        );
        if (res.ok) {
          setFiles((prev) => prev.filter((f) => f.id !== fileId));
        } else {
          toast.error("The file could not be deleted. Try again.");
        }
      } finally {
        setDeleting(null);
      }
    },
    [projectId, confirm],
  );

  const proposalSource = useMemo(() => findProposalSourceFile(files), [files]);
  const proposalAssetPathsById = useMemo(() => {
    const entries = collectProposalAssetReferences(files).map(
      ({ file, path }) => [file.id, path] as const,
    );
    return new Map(entries);
  }, [files]);

  const updateProposalRole = useCallback(
    async (
      fileId: string,
      proposalRole: "source" | "asset" | "none",
      nextAssetPath?: string,
    ) => {
      setProposalUpdating(fileId);
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/files/${fileId}`,
          {
            method: "PATCH",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              proposalRole,
              assetPath: nextAssetPath,
            }),
          },
        );
        if (res.ok) {
          await loadFiles();
          setAssetEditorFileId(null);
          setAssetPath("");
        } else {
          // A failed WRITE the producer asked for, so it speaks through a
          // toast like the delete above. It must not set loadError: that
          // state now renders the load notice, which would claim the file
          // list failed to load when the list is fine and the save is not.
          const data = await res.json().catch(() => null);
          toast.error(
            data?.error || "Proposal file role could not be saved. Try again.",
          );
        }
      } finally {
        setProposalUpdating(null);
      }
    },
    [loadFiles, projectId],
  );

  // Group files by category
  const grouped = PROJECT_FILE_CATEGORIES.map((cat) => ({
    ...cat,
    files: files.filter((f) => f.category === cat.value),
  })).filter((g) => g.files.length > 0);

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Files
            </h2>
            <span className="text-[10px] px-2 py-0.5 bg-card-border/50 text-muted rounded-full">
              {files.length}
            </span>
          </div>
          <p className="text-[10px] text-muted mt-0.5">
            Arbitrary file uploads (briefs, references, photos). For signable
            documents, use the Documents tab.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {proposalSource ? (
            <a
              href={`/app/production/projects/${projectId}/proposal`}
              target="_blank"
              rel="noreferrer"
              className="text-[10px] uppercase tracking-widest px-3 py-2 border border-steel/50 text-steel hover:text-white hover:border-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Open Proposal
            </a>
          ) : null}
          {/* Reading the list again is the only recovery this tab has, for a
              failed load and for a transfer waiting on its row alike, so it
              stays reachable instead of appearing once something is wrong. */}
          <button
            type="button"
            onClick={() => void loadFiles()}
            disabled={loading}
            className="text-[10px] uppercase tracking-widest px-3 py-2 border border-card-border text-muted hover:text-white hover:border-steel transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {loading ? "Refreshing files" : "Refresh files"}
          </button>
          {showUploadForm ? (
            <button
              onClick={() => setShowUploadForm(false)}
              className="bg-white text-black text-xs uppercase tracking-widest px-4 py-2 hover:bg-steel transition-colors font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          ) : null}
          <button type="button" hidden data-project-add-door onClick={() => setShowUploadForm(true)} />
        </div>
      </div>
      <div className="dashboard-card-body space-y-4">
        {loadError ? (
          <LoadFailureNotice
            what="files"
            detail={loadError}
            onRetry={() => void loadFiles()}
            retrying={loading}
          />
        ) : null}

        {pendingTransfer ? (
          <div
            role="status"
            className="border border-amber-500/40 bg-amber-500/10 px-4 py-3.5"
          >
            <p className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-amber-200">
              Transferred, not yet confirmed
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-white/90">
              {pendingTransfer.fileName} finished transferring to storage. It is
              not yet confirmed as attached to this project.
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Submitted as {CATEGORY_LABELS[pendingTransfer.category]}.
              {pendingTransfer.notes.trim()
                ? ` Notes: ${pendingTransfer.notes.trim()}`
                : ""}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Refresh files checks for it again without uploading it a second
              time.
            </p>
          </div>
        ) : null}

        {/* Upload Form */}
        {showUploadForm && (
          <div className="border border-card-border bg-black/40 p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="files-tab-category"
                  className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                >
                  Category
                </label>
                <select
                  id="files-tab-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
                >
                  {PROJECT_FILE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="files-tab-notes-optional"
                  className="block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]"
                >
                  Notes (optional)
                </label>
                <input
                  id="files-tab-notes-optional"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
                  placeholder="Brief description..."
                />
              </div>
            </div>
            <FileUpload
              onUpload={handleUploadComplete}
              handleUploadUrl={`/api/production/projects/${projectId}/files/upload`}
              clientPayload={JSON.stringify({
                category,
                notes: notes || null,
                fileSize: 0,
              })}
              accept={FILE_UPLOAD_ACCEPT}
              maxSizeMB={MAX_FILE_SIZE_MB}
              label="Drop files here or click to browse"
              access="private"
            />
          </div>
        )}

        {/* File List. The empty state is onboarding copy and is only true of a
            project whose files really did load and really are none: a failed
            read and an unconfirmed transfer each speak above instead. A
            refresh keeps the files already on screen rather than replacing
            them with a spinner. */}
        {files.length === 0 ? (
          loading ? (
            <p className="text-muted text-sm">Loading...</p>
          ) : loadError || pendingTransfer ? null : (
            <p className="text-muted text-sm">
              No files yet. Upload signed documents, releases, and other project
              files.
            </p>
          )
        ) : (
          grouped.map((group) => (
            <div key={group.value}>
              <div className="flex items-center gap-2 mb-2">
                <h3 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {group.label}
                </h3>
                <span className="text-[10px] px-1.5 py-0.5 bg-card-border/50 text-muted rounded-full">
                  {group.files.length}
                </span>
              </div>
              <div className="space-y-1 mb-4">
                {group.files.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between py-2 px-3 border border-card-border/50"
                  >
                    <div className="flex flex-1 items-center gap-3 min-w-0">
                      <svg
                        className="w-4 h-4 text-muted shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                        />
                      </svg>
                      <div className="min-w-0 flex-1">
                        <a
                          // SEC P0-2: project files are private blobs.
                          // Read through the admin-auth-gated proxy.
                          href={`/api/production/projects/${projectId}/files/${file.id}/content?download=1`}
                          className="text-sm text-steel hover:text-white truncate block transition-colors"
                        >
                          {file.fileName}
                        </a>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                          {file.fileSize > 0 && (
                            <span className="whitespace-nowrap text-[10px] text-muted">
                              {formatFileSize(file.fileSize)}
                            </span>
                          )}
                          <span className="whitespace-nowrap text-[10px] text-muted">
                            {file.uploadedByName}
                          </span>
                          <span
                            className={`whitespace-nowrap text-[9px] px-1.5 py-0.5 rounded ${
                              file.uploadedBy === "producer"
                                ? "bg-steel/10 text-steel"
                                : "bg-amber-900/30 text-amber-300"
                            }`}
                          >
                            {file.uploadedBy === "producer" ? "Team" : "Client"}
                          </span>
                          <span className="whitespace-nowrap text-[10px] text-muted">
                            {formatDate(file.createdAt)}
                          </span>
                        </div>
                        {clearProposalFileDirective(file.notes) && (
                          <p className="text-[10px] text-muted mt-0.5 truncate">
                            {clearProposalFileDirective(file.notes)}
                          </p>
                        )}
                        <ProposalFileControls
                          file={file}
                          projectId={projectId}
                          activeSource={proposalSource?.id === file.id}
                          markedSource={
                            readProposalFileDirective(file.notes)?.kind ===
                            "source"
                          }
                          assetPath={
                            proposalAssetPathsById.get(file.id) ?? null
                          }
                          editingAsset={assetEditorFileId === file.id}
                          pending={proposalUpdating === file.id}
                          assetPathDraft={assetPath}
                          onAssetPathDraft={setAssetPath}
                          onUseAsSource={() =>
                            updateProposalRole(file.id, "source")
                          }
                          onClear={() => updateProposalRole(file.id, "none")}
                          onStartAsset={() => {
                            setAssetEditorFileId(file.id);
                            setAssetPath(
                              proposalAssetPathsById.get(file.id) ??
                                defaultProposalAssetPath(file.fileName),
                            );
                          }}
                          onCancelAsset={() => {
                            setAssetEditorFileId(null);
                            setAssetPath("");
                          }}
                          onSaveAsset={() =>
                            updateProposalRole(file.id, "asset", assetPath)
                          }
                        />
                        <FileShareControls
                          projectId={projectId}
                          fileId={file.id}
                          fileName={file.fileName}
                        />
                      </div>
                    </div>
                    <button
                      onClick={() => handleDelete(file.id)}
                      disabled={deleting === file.id}
                      className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest ml-3 shrink-0 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
                    >
                      {deleting === file.id ? "..." : "Delete"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
      {ConfirmDialogEl}
    </div>
  );
}

function ProposalFileControls({
  file,
  projectId,
  activeSource,
  markedSource,
  assetPath,
  editingAsset,
  pending,
  assetPathDraft,
  onAssetPathDraft,
  onUseAsSource,
  onClear,
  onStartAsset,
  onCancelAsset,
  onSaveAsset,
}: {
  file: ProjectFile;
  projectId: string;
  activeSource: boolean;
  markedSource: boolean;
  assetPath: string | null;
  editingAsset: boolean;
  pending: boolean;
  assetPathDraft: string;
  onAssetPathDraft: (value: string) => void;
  onUseAsSource: () => void;
  onClear: () => void;
  onStartAsset: () => void;
  onCancelAsset: () => void;
  onSaveAsset: () => void;
}) {
  const html = isHtmlFile(file);
  const proposalHref = `/app/production/projects/${projectId}/proposal`;

  if (editingAsset) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={assetPathDraft}
          onChange={(event) => onAssetPathDraft(event.target.value)}
          className="min-w-[220px] bg-black/60 border border-card-border text-white text-xs px-2 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
          placeholder="assets/file-name.ext"
          aria-label={`Proposal asset path for ${file.fileName}`}
        />
        <button
          type="button"
          onClick={onSaveAsset}
          disabled={pending}
          className="text-[9px] uppercase tracking-widest text-steel hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {pending ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          onClick={onCancelAsset}
          disabled={pending}
          className="text-[9px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (activeSource || assetPath) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-[9px] uppercase tracking-widest px-1.5 py-0.5 border border-steel/40 text-steel font-[family-name:var(--font-heading)]">
          {activeSource ? "Proposal" : assetPath}
        </span>
        {activeSource ? (
          <a
            href={proposalHref}
            target="_blank"
            rel="noreferrer"
            className="text-[9px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)] transition-colors"
          >
            Open
          </a>
        ) : null}
        {markedSource || assetPath ? (
          <button
            type="button"
            onClick={onClear}
            disabled={pending}
            className="text-[9px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            {pending ? "Saving..." : "Clear"}
          </button>
        ) : null}
        {!markedSource && html ? (
          <button
            type="button"
            onClick={onUseAsSource}
            disabled={pending}
            className="text-[9px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
          >
            Use as proposal
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {html ? (
        <button
          type="button"
          onClick={onUseAsSource}
          disabled={pending}
          className="text-[9px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
        >
          {pending ? "Saving..." : "Use as proposal"}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onStartAsset}
        disabled={pending}
        className="text-[9px] uppercase tracking-widest text-muted hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
      >
        Map asset
      </button>
    </div>
  );
}
