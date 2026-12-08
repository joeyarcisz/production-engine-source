"use client";

/* eslint-disable react-hooks/set-state-in-effect, react-hooks/immutability, react-hooks/preserve-manual-memoization --
   GLM Admin clone (module 3): the donor client component is kept VERBATIM;
   PE's stricter compiler rules flag the donor patterns. Revisit per-component
   when the clone stabilizes. */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FileUpload from "@/components/admin/FileUpload";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminJson, adminOk, adminErrorMessage } from "@/lib/admin-fetch";
import { formatAdminDate } from "@/lib/dates";
import { FILE_UPLOAD_ACCEPT, MAX_FILE_SIZE_MB } from "@/lib/portal-types";
import {
  computeScriptMetadata,
  formatScriptMetadataLine,
} from "@/lib/script-metadata";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

const ScriptDiffModal = dynamic(() => import("./ScriptDiffModal"), {
  ssr: false,
});

type ScriptStatus =
  | "RAW_INTAKE"
  | "INTERNAL_DRAFT"
  | "CLIENT_REVIEW"
  | "LOCKED"
  | "PRODUCTION_SCRIPT"
  | "ON_SET_REVISION"
  | "POST_REVISION"
  | "FINAL_ARCHIVE";

interface ScriptFile {
  id: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileSize: number;
  createdAt: string;
}

interface Script {
  id: string;
  version: number;
  title: string;
  status: ScriptStatus;
  content: string | null;
  revisionNotes: string | null;
  pageCount: number | null;
  runtimeSeconds: number | null;
  speakingRoleCount: number | null;
  locationCount: number | null;
  voNeeded: boolean;
  source: string | null;
  externalDocUrl: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  files: ScriptFile[];
}

const STATUS_LABELS: Record<ScriptStatus, string> = {
  RAW_INTAKE: "As received",
  INTERNAL_DRAFT: "Internal draft",
  CLIENT_REVIEW: "Client review",
  LOCKED: "Locked",
  PRODUCTION_SCRIPT: "Production script",
  ON_SET_REVISION: "On-set revision",
  POST_REVISION: "Post revision",
  FINAL_ARCHIVE: "Final archive",
};

const STATUS_ORDER: ScriptStatus[] = [
  "RAW_INTAKE",
  "INTERNAL_DRAFT",
  "CLIENT_REVIEW",
  "LOCKED",
  "PRODUCTION_SCRIPT",
  "ON_SET_REVISION",
  "POST_REVISION",
  "FINAL_ARCHIVE",
];

const ACTION_GATE: ScriptStatus[] = [
  "INTERNAL_DRAFT",
  "CLIENT_REVIEW",
  "LOCKED",
  "PRODUCTION_SCRIPT",
];

interface ScriptWorkspaceProps {
  projectId: string;
  initialScripts: Script[];
  hasBrief: boolean;
}

type CreateMode = "blank" | "paste" | "import" | "generate";

export default function ScriptWorkspace({
  projectId,
  initialScripts,
  hasBrief,
}: ScriptWorkspaceProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [scripts, setScripts] = useState<Script[]>(initialScripts);
  const [activeId, setActiveId] = useState<string | null>(
    initialScripts[0]?.id ?? null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftStatus, setDraftStatus] = useState<ScriptStatus>("INTERNAL_DRAFT");
  const [draftContent, setDraftContent] = useState("");
  const [draftRevisionNotes, setDraftRevisionNotes] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<CreateMode | null>(null);
  const [cTitle, setCTitle] = useState("");
  const [cCreatedBy, setCCreatedBy] = useState("");
  const [cContent, setCContent] = useState("");
  const [cExternalUrl, setCExternalUrl] = useState("");
  const [cSaving, setCSaving] = useState(false);

  const [extracting, setExtracting] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  const [compareWith, setCompareWith] = useState<string | null>(null);

  const active = useMemo(
    () => scripts.find((s) => s.id === activeId) ?? null,
    [scripts, activeId],
  );

  useEffect(() => {
    if (!active) {
      setDraftTitle("");
      setDraftStatus("INTERNAL_DRAFT");
      setDraftContent("");
      setDraftRevisionNotes("");
      setDirty(false);
      return;
    }
    setDraftTitle(active.title);
    setDraftStatus(active.status);
    setDraftContent(active.content ?? "");
    setDraftRevisionNotes(active.revisionNotes ?? "");
    setDirty(false);
    setSaveError(null);
  }, [active]);

  // Auto-dismiss the toast strip after 4 seconds.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const previousVersion = useMemo(() => {
    if (!active) return null;
    return (
      scripts.find((s) => s.version === active.version - 1) ?? null
    );
  }, [scripts, active]);

  const liveMeta = useMemo(
    () => computeScriptMetadata(draftContent),
    [draftContent],
  );

  const handleSave = useCallback(async () => {
    if (!active) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await adminJson<Script>(
        `/api/production/projects/${projectId}/scripts/${active.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: draftTitle,
            status: draftStatus,
            content: draftContent,
            revisionNotes: draftRevisionNotes,
          }),
        },
        "The script could not be saved. Try again.",
      );
      setScripts((prev) =>
        prev.map((s) =>
          s.id === updated.id ? { ...updated, files: s.files } : s,
        ),
      );
      // A LOCKED or PRODUCTION_SCRIPT transition retires every other version
      // server-side; reload to pick up the cascading status flip.
      if (
        draftStatus === "LOCKED" ||
        draftStatus === "PRODUCTION_SCRIPT"
      ) {
        await reload();
      }
      setDirty(false);
    } catch (error) {
      setSaveError(
        adminErrorMessage(error, "The script could not be saved. Try again."),
      );
    } finally {
      setSaving(false);
    }
  }, [active, projectId, draftTitle, draftStatus, draftContent, draftRevisionNotes]);

  const reload = useCallback(async () => {
    try {
      const data = await adminJson<Script[]>(
        `/api/production/projects/${projectId}/scripts`,
        { credentials: "include" },
        "Scripts could not be reloaded. Try again.",
      );
      setScripts(data);
      if (!data.find((s) => s.id === activeId)) {
        setActiveId(data[0]?.id ?? null);
      }
    } catch (error) {
      setLoadError(
        adminErrorMessage(error, "Scripts could not be reloaded. Try again."),
      );
    }
  }, [projectId, activeId]);

  const resetCreate = useCallback(() => {
    setCreateMode(null);
    setCTitle("");
    setCCreatedBy("");
    setCContent("");
    setCExternalUrl("");
  }, []);

  const openCreate = useCallback((mode: CreateMode) => {
    setCreateMode(mode);
    setCreateOpen(true);
  }, []);

  const closeCreate = useCallback(() => {
    setCreateOpen(false);
    resetCreate();
  }, [resetCreate]);

  const handleCreate = useCallback(async () => {
    if (!createMode) return;
    if (createMode === "generate") {
      setGenerating(true);
      try {
        const result = await adminJson<{ script: Script }>(
          `/api/production/projects/${projectId}/scripts/generate`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({}),
          },
          "The script could not be generated. Try again.",
        );
        setScripts((prev) => [result.script, ...prev]);
        setActiveId(result.script.id);
        setToast(`Generated v${result.script.version} from brief`);
        closeCreate();
      } catch (error) {
        setSaveError(
          adminErrorMessage(error, "The script could not be generated. Try again."),
        );
      } finally {
        setGenerating(false);
      }
      return;
    }

    if (!cTitle.trim() || !cCreatedBy.trim()) {
      setSaveError("Title and your name are required");
      return;
    }
    setCSaving(true);
    try {
      const body: Record<string, unknown> = {
        title: cTitle.trim(),
        createdBy: cCreatedBy.trim(),
        status: "INTERNAL_DRAFT",
        source:
          createMode === "blank"
            ? "manual"
            : createMode === "paste"
            ? "pasted"
            : "imported_gdoc",
      };
      if (createMode === "paste") body.content = cContent;
      if (createMode === "import") body.externalDocUrl = cExternalUrl.trim();

      const created = await adminJson<Script>(
        `/api/production/projects/${projectId}/scripts`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        },
        "The script could not be created. Try again.",
      );
      setScripts((prev) => [created, ...prev]);
      setActiveId(created.id);
      setToast(`Created script v${created.version}`);
      closeCreate();
    } catch (error) {
      setSaveError(
        adminErrorMessage(error, "The script could not be created. Try again."),
      );
    } finally {
      setCSaving(false);
    }
  }, [createMode, projectId, cTitle, cCreatedBy, cContent, cExternalUrl, closeCreate]);

  const handleDelete = useCallback(async () => {
    if (!active) return;
    const ok = await confirm({
      title: `Delete v${active.version}?`,
      message: "This permanently removes this version of the script.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await adminOk(
        `/api/production/projects/${projectId}/scripts/${active.id}`,
        { method: "DELETE", credentials: "include" },
        "The script could not be deleted. Try again.",
      );
      setScripts((prev) => {
        const next = prev.filter((s) => s.id !== active.id);
        setActiveId(next[0]?.id ?? null);
        return next;
      });
    } catch (error) {
      setSaveError(
        adminErrorMessage(error, "The script could not be deleted. Try again."),
      );
    }
  }, [active, confirm, projectId]);

  const handleFileUpload = useCallback(
    async (upload: { url: string; fileName: string; fileType: string; fileSize: number }) => {
      if (!active) return;
      try {
        const file = await adminJson<ScriptFile>(
          `/api/production/projects/${projectId}/scripts/${active.id}/files`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              fileName: upload.fileName,
              fileUrl: upload.url,
              fileType: upload.fileType,
              fileSize: upload.fileSize,
            }),
          },
          "The file could not be attached. Try again.",
        );
        setScripts((prev) =>
          prev.map((s) =>
            s.id === active.id ? { ...s, files: [...s.files, file] } : s,
          ),
        );
      } catch (error) {
        setSaveError(
          adminErrorMessage(error, "The file could not be attached. Try again."),
        );
      }
    },
    [active, projectId],
  );

  const handleExtract = useCallback(
    async (kind: "shotlist" | "locations" | "talent" | "vo") => {
      if (!active) return;
      setExtracting(kind);
      try {
        const result = await adminJson<{
          summary: Record<string, number | boolean>;
        }>(
          `/api/production/projects/${projectId}/scripts/${active.id}/extract`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ kind }),
          },
          "The extract did not complete. Try again.",
        );
        const s = result.summary;
        if (kind === "shotlist") {
          setToast(
            `Created ${s.shots ?? 0} shots across ${s.shotLists ?? 0} scenes`,
          );
        } else if (kind === "locations") {
          setToast(`Added ${s.linked ?? 0} locations to project`);
        } else if (kind === "talent") {
          setToast(`Added ${s.created ?? 0} roles to cast`);
        } else {
          setToast(`Captured ${s.sections ?? 0} VO sections`);
          // VO writes back to the script.
          await reload();
        }
      } catch (error) {
        setSaveError(
          adminErrorMessage(error, "The extract did not complete. Try again."),
        );
      } finally {
        setExtracting(null);
      }
    },
    [active, projectId, reload],
  );

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onContentChange = useCallback((next: string) => {
    setDraftContent(next);
    setDirty(true);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      // Local-only recompute; the server recomputes on save.
    }, 800);
  }, []);

  const empty = scripts.length === 0;

  return (
    <AdminPaperPage width="wide">
      {ConfirmDialogEl}

      {loadError ? (
        <div className="mb-4 border border-amber-400/40 bg-amber-400/[0.05] px-3 py-2 text-xs text-amber-100">
          {loadError}
        </div>
      ) : null}

      {toast ? (
        <div className="mb-4 border border-emerald-400/40 bg-emerald-400/[0.05] px-3 py-2 text-xs text-emerald-100">
          {toast}
        </div>
      ) : null}

      {empty ? (
        <EmptyLauncher hasBrief={hasBrief} onPick={openCreate} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="lg:border-r lg:border-card-border lg:pr-5">
            <div className="flex items-center justify-between border-b border-card-border pb-3">
              <h1 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.2em] text-white">
                Script
              </h1>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCreateOpen((v) => !v)}
                  className="border border-card-border bg-[#060606] px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-steel hover:text-white font-[family-name:var(--font-heading)]"
                >
                  + New version
                </button>
                {createOpen && !createMode ? (
                  <div className="absolute right-0 z-20 mt-1 w-48 border border-card-border bg-[#060606]">
                    <button
                      type="button"
                      onClick={() => openCreate("blank")}
                      className="block w-full px-3 py-2 text-left text-[11px] uppercase tracking-widest text-steel hover:bg-white/[0.04] font-[family-name:var(--font-heading)]"
                    >
                      Blank draft
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreate("paste")}
                      className="block w-full px-3 py-2 text-left text-[11px] uppercase tracking-widest text-steel hover:bg-white/[0.04] font-[family-name:var(--font-heading)]"
                    >
                      Paste script
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreate("import")}
                      className="block w-full px-3 py-2 text-left text-[11px] uppercase tracking-widest text-steel hover:bg-white/[0.04] font-[family-name:var(--font-heading)]"
                    >
                      Import Google Doc
                    </button>
                    {hasBrief ? (
                      <button
                        type="button"
                        onClick={() => openCreate("generate")}
                        className="block w-full px-3 py-2 text-left text-[11px] uppercase tracking-widest text-steel hover:bg-white/[0.04] font-[family-name:var(--font-heading)]"
                      >
                        Generate from brief
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            <ul className="mt-3 divide-y divide-card-border">
              {scripts.map((s) => {
                const isActive = s.id === activeId;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(s.id)}
                      className={`block w-full py-2 text-left transition-colors ${
                        isActive ? "bg-white/[0.04]" : "hover:bg-white/[0.02]"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2 px-2">
                        <span className="text-sm text-steel">v{s.version}</span>
                        <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          {STATUS_LABELS[s.status]}
                        </span>
                      </div>
                      <p className="truncate px-2 text-xs text-chrome">{s.title}</p>
                      <p className="px-2 text-[10px] text-muted">
                        {formatAdminDate(s.updatedAt, { month: "short", day: "numeric" })} · {s.createdBy}
                        {s.pageCount != null ? ` · ${s.pageCount}pp` : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <section>
            {!active ? (
              <p className="text-xs text-muted">Select a version to begin.</p>
            ) : (
              <>
                <header className="flex flex-wrap items-center gap-3 border-b border-card-border pb-3">
                  <input
                    value={draftTitle}
                    onChange={(e) => {
                      setDraftTitle(e.target.value);
                      setDirty(true);
                    }}
                    className="flex-1 min-w-0 bg-transparent text-lg text-white outline-none font-[family-name:var(--font-heading)] uppercase tracking-[0.1em]"
                  />
                  <select
                    value={draftStatus}
                    onChange={(e) => {
                      setDraftStatus(e.target.value as ScriptStatus);
                      setDirty(true);
                    }}
                    className="border border-card-border bg-[#060606] px-2 py-1 text-[11px] uppercase tracking-[0.2em] text-steel outline-none focus:border-chrome font-[family-name:var(--font-heading)]"
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={!dirty || saving}
                    className="border border-steel bg-steel px-3 py-1 text-[11px] uppercase tracking-[0.2em] text-black disabled:opacity-40 font-[family-name:var(--font-heading)]"
                  >
                    {saving ? "Saving…" : dirty ? "Save" : "Saved"}
                  </button>
                  {previousVersion ? (
                    <button
                      type="button"
                      onClick={() => setCompareWith(previousVersion.id)}
                      className="border border-card-border px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-steel hover:text-white font-[family-name:var(--font-heading)]"
                    >
                      Compare to v{previousVersion.version}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-muted hover:text-white font-[family-name:var(--font-heading)]"
                  >
                    Delete
                  </button>
                </header>

                {draftContent.trim() ? (
                  <p className="mt-3 text-[11px] text-muted">
                    {formatScriptMetadataLine(liveMeta)}
                  </p>
                ) : null}

                {saveError ? (
                  <p className="mt-3 text-xs text-amber-100">{saveError}</p>
                ) : null}

                <textarea
                  value={draftContent}
                  onChange={(e) => onContentChange(e.target.value)}
                  rows={20}
                  placeholder={
                    "FADE IN.\n\nEXT. WAREHOUSE LOADING DOCK - DAY\n\nJOHN: ..."
                  }
                  className="mt-3 w-full resize-y border border-card-border bg-[#060606] px-3 py-2 font-mono text-sm leading-relaxed text-steel outline-none focus:border-chrome"
                />

                <label className="mt-3 block text-xs text-chrome">
                  <span className="block uppercase tracking-widest text-[10px] text-muted">
                    Revision notes
                  </span>
                  <textarea
                    value={draftRevisionNotes}
                    onChange={(e) => {
                      setDraftRevisionNotes(e.target.value);
                      setDirty(true);
                    }}
                    rows={3}
                    className="mt-1 w-full resize-y border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
                  />
                </label>

                {active.externalDocUrl ? (
                  <p className="mt-3 text-[11px] text-muted">
                    External doc:{" "}
                    <a
                      href={active.externalDocUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-steel hover:text-white underline"
                    >
                      {active.externalDocUrl}
                    </a>
                  </p>
                ) : null}

                {ACTION_GATE.includes(active.status) ? (
                  <div className="mt-5 border-t border-card-border pt-4">
                    <h2 className="text-[10px] uppercase tracking-[0.2em] text-muted font-[family-name:var(--font-heading)]">
                      Production actions
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <ActionButton
                        label="Generate shot list"
                        busyLabel="Generating…"
                        busy={extracting === "shotlist"}
                        disabled={extracting !== null}
                        onClick={() => handleExtract("shotlist")}
                      />
                      <ActionButton
                        label="Extract locations"
                        busyLabel="Extracting…"
                        busy={extracting === "locations"}
                        disabled={extracting !== null}
                        onClick={() => handleExtract("locations")}
                      />
                      <ActionButton
                        label="Extract talent"
                        busyLabel="Extracting…"
                        busy={extracting === "talent"}
                        disabled={extracting !== null}
                        onClick={() => handleExtract("talent")}
                      />
                      <ActionButton
                        label="Generate VO pull"
                        busyLabel="Generating…"
                        busy={extracting === "vo"}
                        disabled={extracting !== null}
                        onClick={() => handleExtract("vo")}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="mt-5">
                  <h2 className="text-[10px] uppercase tracking-[0.2em] text-muted font-[family-name:var(--font-heading)]">
                    Attachments
                  </h2>
                  {active.files.length > 0 ? (
                    <ul className="mt-2 divide-y divide-card-border border border-card-border">
                      {active.files.map((f) => (
                        <li
                          key={f.id}
                          className="flex items-center justify-between px-3 py-2 text-xs text-chrome"
                        >
                          <span className="truncate">{f.fileName}</span>
                          <a
                            href={f.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
                          >
                            Open
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="mt-2">
                    <FileUpload
                      accept={FILE_UPLOAD_ACCEPT}
                      maxSizeMB={MAX_FILE_SIZE_MB}
                      label="Attach a script file (PDF, DOCX, etc.)"
                      onUpload={handleFileUpload}
                    />
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {createOpen && createMode ? (
        <CreateModal
          mode={createMode}
          title={cTitle}
          createdBy={cCreatedBy}
          content={cContent}
          externalUrl={cExternalUrl}
          saving={cSaving || generating}
          error={saveError}
          onTitle={setCTitle}
          onCreatedBy={setCCreatedBy}
          onContent={setCContent}
          onExternalUrl={setCExternalUrl}
          onCancel={closeCreate}
          onSubmit={handleCreate}
        />
      ) : null}

      {compareWith && active ? (
        <ScriptDiffModal
          projectId={projectId}
          aId={compareWith}
          bId={active.id}
          aVersion={previousVersion?.version ?? 0}
          bVersion={active.version}
          onClose={() => setCompareWith(null)}
        />
      ) : null}
    </AdminPaperPage>
  );
}

function EmptyLauncher({
  hasBrief,
  onPick,
}: {
  hasBrief: boolean;
  onPick: (mode: CreateMode) => void;
}) {
  return (
    <div className="max-w-2xl">
      <h1 className="font-[family-name:var(--font-heading)] text-xl uppercase tracking-[0.2em] text-white">
        Script
      </h1>
      <p className="mt-1 text-xs text-muted">No scripts attached yet.</p>
      <p className="mt-1 text-xs text-chrome">
        Start from a brief, upload a draft, or generate a production script.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <LauncherButton label="Create script draft" onClick={() => onPick("blank")} />
        <LauncherButton label="Import Google Doc" onClick={() => onPick("import")} />
        <LauncherButton label="Paste script" onClick={() => onPick("paste")} />
        {hasBrief ? (
          <LauncherButton
            label="Generate from brief"
            onClick={() => onPick("generate")}
            primary
          />
        ) : null}
      </div>
    </div>
  );
}

function LauncherButton({
  label,
  onClick,
  primary,
}: {
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  const base =
    "px-3 py-2 text-[11px] uppercase tracking-[0.2em] font-[family-name:var(--font-heading)] transition-colors";
  return primary ? (
    <button
      type="button"
      onClick={onClick}
      className={`${base} border border-steel bg-steel text-black hover:opacity-90`}
    >
      {label}
    </button>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className={`${base} border border-card-border bg-[#060606] text-steel hover:border-chrome hover:text-white`}
    >
      {label}
    </button>
  );
}

function ActionButton({
  label,
  busyLabel,
  busy,
  disabled,
  onClick,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="border border-card-border bg-[#060606] px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-steel hover:border-chrome hover:text-white disabled:opacity-40 font-[family-name:var(--font-heading)]"
    >
      {busy ? busyLabel : label}
    </button>
  );
}

function CreateModal({
  mode,
  title,
  createdBy,
  content,
  externalUrl,
  saving,
  error,
  onTitle,
  onCreatedBy,
  onContent,
  onExternalUrl,
  onCancel,
  onSubmit,
}: {
  mode: CreateMode;
  title: string;
  createdBy: string;
  content: string;
  externalUrl: string;
  saving: boolean;
  error: string | null;
  onTitle: (v: string) => void;
  onCreatedBy: (v: string) => void;
  onContent: (v: string) => void;
  onExternalUrl: (v: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  if (mode === "generate") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
        <div className="w-full max-w-md border border-card-border bg-card p-5">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.2em] text-white">
            Generate from brief
          </h2>
          <p className="mt-2 text-xs text-chrome">
            AP will read the most recent brief on this project and draft a v1 internal script. Takes about a minute.
          </p>
          {error ? <p className="mt-3 text-xs text-amber-100">{error}</p> : null}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={onSubmit}
              disabled={saving}
              className="border border-steel bg-steel px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-black disabled:opacity-40 font-[family-name:var(--font-heading)]"
            >
              {saving ? "Generating…" : "Generate"}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-chrome hover:text-white font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg border border-card-border bg-card p-5">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.2em] text-white">
          {mode === "blank" ? "New blank draft" : mode === "paste" ? "Paste script" : "Import Google Doc"}
        </h2>
        <div className="mt-3 grid gap-3">
          <label className="block text-xs text-chrome">
            <span className="block uppercase tracking-widest text-[10px] text-muted">Title</span>
            <input aria-label="Script v1"
              value={title}
              onChange={(e) => onTitle(e.target.value)}
              placeholder="Script v1"
              className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
            />
          </label>
          <label className="block text-xs text-chrome">
            <span className="block uppercase tracking-widest text-[10px] text-muted">Your name</span>
            <input aria-label="Your name"
              value={createdBy}
              onChange={(e) => onCreatedBy(e.target.value)}
              placeholder="Your name"
              className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
            />
          </label>
          {mode === "paste" ? (
            <label className="block text-xs text-chrome">
              <span className="block uppercase tracking-widest text-[10px] text-muted">Script body</span>
              <textarea aria-label="Paste the full script here."
                value={content}
                onChange={(e) => onContent(e.target.value)}
                rows={10}
                placeholder="Paste the full script here."
                className="mt-1 w-full resize-y border border-card-border bg-[#060606] px-2 py-1.5 font-mono text-sm text-steel outline-none focus:border-chrome"
              />
            </label>
          ) : null}
          {mode === "import" ? (
            <label className="block text-xs text-chrome">
              <span className="block uppercase tracking-widest text-[10px] text-muted">Google Doc URL</span>
              <input aria-label="https://docs.google.com/document/d/…"
                value={externalUrl}
                onChange={(e) => onExternalUrl(e.target.value)}
                placeholder="https://docs.google.com/document/d/…"
                className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
              />
            </label>
          ) : null}
        </div>
        {error ? <p className="mt-3 text-xs text-amber-100">{error}</p> : null}
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={onSubmit}
            disabled={saving}
            className="border border-steel bg-steel px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-black disabled:opacity-40 font-[family-name:var(--font-heading)]"
          >
            {saving ? "Creating…" : "Create"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-chrome hover:text-white font-[family-name:var(--font-heading)]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
