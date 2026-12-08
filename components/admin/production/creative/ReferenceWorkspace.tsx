"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor client component is kept VERBATIM;
   PE's stricter compiler rules flag the donor patterns. Revisit per-component
   when the clone stabilizes. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import FileUpload from "@/components/admin/FileUpload";
import LocalResourceLink from "@/components/admin/LocalResourceLink";
import { adminJson, adminOk, adminErrorMessage } from "@/lib/admin-fetch";
import { formatAdminDate } from "@/lib/dates";
import { FILE_UPLOAD_ACCEPT, MAX_FILE_SIZE_MB } from "@/lib/portal-types";
import { REFERENCE_CATEGORY_LABELS, type ReferenceCategory } from "@/lib/production-types";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export interface ReferenceItem {
  id: string;
  title: string;
  category: ReferenceCategory;
  description: string | null;
  sourceAttribution: string | null;
  fileUrl: string | null;
  externalUrl: string | null;
  fileType: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface ReferenceWorkspaceProps {
  projectId: string;
  /** Title shown in the heading row. */
  title: string;
  /** Short, one-line description shown under the heading. */
  subtitle: string;
  /**
   * Categories of ReferenceItem this workspace owns. The first category is the
   * default for newly-added items. The full set governs what loads from the
   * shared references API and what shows up in the list.
   */
  categories: ReferenceCategory[];
  /** Label for the primary add action. */
  addLabel: string;
  /** Placeholder text for the title input. */
  titlePlaceholder: string;
  /**
   * When true, the workspace prefers visual rendering (image grid) for items
   * that have an image fileUrl. Used for Storyboard and Visual References.
   * Other workspaces render as a flat list.
   */
  visualMode?: boolean;
}

function isImageType(fileType: string | null) {
  return Boolean(fileType?.startsWith("image/"));
}

export default function ReferenceWorkspace({
  projectId,
  title,
  subtitle,
  categories,
  addLabel,
  titlePlaceholder,
  visualMode = false,
}: ReferenceWorkspaceProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [items, setItems] = useState<ReferenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [fTitle, setFTitle] = useState("");
  const [fCategory, setFCategory] = useState<ReferenceCategory>(categories[0]);
  const [fDescription, setFDescription] = useState("");
  const [fSourceAttribution, setFSourceAttribution] = useState("");
  const [fMode, setFMode] = useState<"file" | "url">(visualMode ? "file" : "url");
  const [fExternalUrl, setFExternalUrl] = useState("");
  const [fFileUrl, setFFileUrl] = useState("");
  const [fFileType, setFFileType] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Stable key for the categories prop so loadItems doesn't refire on every
  // parent render. The categories list is fixed per page; this keeps the
  // effect dep array referentially stable across renders.
  const categoryKey = categories.join(",");

  const loadItems = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const all = await adminJson<ReferenceItem[]>(
        `/api/production/projects/${projectId}/references`,
        { credentials: "include" },
        "References could not be loaded. Try again.",
      );
      const allowed = new Set(categoryKey.split(","));
      setItems(all.filter((item) => allowed.has(item.category)));
    } catch (error) {
      setLoadError(
        adminErrorMessage(error, "References could not be loaded. Try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, categoryKey]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const resetForm = useCallback(() => {
    setFTitle("");
    setFCategory(categories[0]);
    setFDescription("");
    setFSourceAttribution("");
    setFMode(visualMode ? "file" : "url");
    setFExternalUrl("");
    setFFileUrl("");
    setFFileType("");
    setSaveError(null);
  }, [categories, visualMode]);

  function openForm() {
    resetForm();
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    resetForm();
  }

  const handleSave = useCallback(async () => {
    if (!fTitle.trim()) {
      setSaveError("Title is required");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const body = {
        title: fTitle.trim(),
        category: fCategory,
        description: fDescription.trim() || null,
        sourceAttribution: fSourceAttribution.trim() || null,
        fileUrl: fMode === "file" ? fFileUrl || null : null,
        externalUrl: fMode === "url" ? fExternalUrl.trim() || null : null,
        fileType: fMode === "file" ? fFileType || null : null,
      };
      const created = await adminJson<ReferenceItem>(
        `/api/production/projects/${projectId}/references`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(body),
        },
        "The reference could not be added. Try again.",
      );
      setItems((prev) => [...prev, created].sort((a, b) => a.sortOrder - b.sortOrder));
      setFormOpen(false);
      resetForm();
    } catch (error) {
      setSaveError(
        adminErrorMessage(error, "The reference could not be added. Try again."),
      );
    } finally {
      setSaving(false);
    }
  }, [
    projectId,
    fTitle,
    fCategory,
    fDescription,
    fSourceAttribution,
    fMode,
    fExternalUrl,
    fFileUrl,
    fFileType,
    resetForm,
  ]);

  const handleDelete = useCallback(
    async (item: ReferenceItem) => {
      const ok = await confirm({
        title: `Delete "${item.title}"?`,
        message: "This removes the entry from the project. It cannot be undone.",
        confirmLabel: "Delete",
        destructive: true,
      });
      if (!ok) return;
      try {
        await adminOk(
          `/api/production/projects/${projectId}/references/${item.id}`,
          { method: "DELETE", credentials: "include" },
          "The reference could not be deleted. Try again.",
        );
        setItems((prev) => prev.filter((entry) => entry.id !== item.id));
      } catch (error) {
        setLoadError(
          adminErrorMessage(error, "The reference could not be deleted. Try again."),
        );
      }
    },
    [projectId, confirm],
  );

  const imageItems = useMemo(
    () => items.filter((item) => item.fileUrl && isImageType(item.fileType)),
    [items],
  );
  const otherItems = useMemo(
    () => items.filter((item) => !(item.fileUrl && isImageType(item.fileType))),
    [items],
  );

  return (
    <AdminPaperPage width="wide">
      {ConfirmDialogEl}

      <header className="flex items-start justify-between gap-4 border-b border-card-border pb-4">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-xl uppercase tracking-[0.2em] text-white">
            {title}
          </h1>
          <p className="mt-1 text-xs text-muted">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openForm}
          className="shrink-0 border border-card-border bg-[#060606] px-3 py-2 text-[11px] uppercase tracking-[0.2em] text-steel transition-colors hover:border-chrome hover:text-white font-[family-name:var(--font-heading)]"
        >
          {addLabel}
        </button>
      </header>

      {loadError ? (
        <div className="mt-4 border border-amber-400/40 bg-amber-400/[0.05] px-3 py-2 text-xs text-amber-100">
          {loadError}
        </div>
      ) : null}

      {formOpen ? (
        <section className="mt-5 border border-card-border bg-card p-4">
          <h2 className="text-[11px] uppercase tracking-[0.2em] text-white font-[family-name:var(--font-heading)]">
            {addLabel}
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-chrome">
              <span className="block uppercase tracking-widest text-[10px] text-muted">Title</span>
              <input
                value={fTitle}
                onChange={(event) => setFTitle(event.target.value)}
                placeholder={titlePlaceholder}
                className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
              />
            </label>

            {categories.length > 1 ? (
              <label className="block text-xs text-chrome">
                <span className="block uppercase tracking-widest text-[10px] text-muted">Category</span>
                <select
                  value={fCategory}
                  onChange={(event) => setFCategory(event.target.value as ReferenceCategory)}
                  className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {REFERENCE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="block text-xs text-chrome sm:col-span-2">
              <span className="block uppercase tracking-widest text-[10px] text-muted">
                Notes (optional)
              </span>
              <textarea
                value={fDescription}
                onChange={(event) => setFDescription(event.target.value)}
                rows={3}
                className="mt-1 w-full resize-y border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
              />
            </label>

            <label className="block text-xs text-chrome">
              <span className="block uppercase tracking-widest text-[10px] text-muted">
                Source (optional)
              </span>
              <input aria-label="Director, photographer, brand…"
                value={fSourceAttribution}
                onChange={(event) => setFSourceAttribution(event.target.value)}
                placeholder="Director, photographer, brand…"
                className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
              />
            </label>

            <div className="text-xs text-chrome">
              <span className="block uppercase tracking-widest text-[10px] text-muted">Attach</span>
              <div className="mt-1 inline-flex border border-card-border">
                <button
                  type="button"
                  onClick={() => setFMode("file")}
                  className={`px-2 py-1 text-[11px] uppercase tracking-widest ${
                    fMode === "file" ? "bg-white/[0.08] text-white" : "text-chrome hover:text-white"
                  }`}
                >
                  File
                </button>
                <button
                  type="button"
                  onClick={() => setFMode("url")}
                  className={`px-2 py-1 text-[11px] uppercase tracking-widest ${
                    fMode === "url" ? "bg-white/[0.08] text-white" : "text-chrome hover:text-white"
                  }`}
                >
                  URL
                </button>
              </div>
            </div>

            {fMode === "file" ? (
              <div className="sm:col-span-2">
                <FileUpload
                  accept={FILE_UPLOAD_ACCEPT}
                  maxSizeMB={MAX_FILE_SIZE_MB}
                  label="Drop file here or click to browse"
                  onUpload={(result) => {
                    setFFileUrl(result.url);
                    setFFileType(result.fileType);
                  }}
                />
                {fFileUrl ? (
                  <p className="mt-2 text-[11px] text-muted">Attached. Save to confirm.</p>
                ) : null}
              </div>
            ) : (
              <label className="block text-xs text-chrome sm:col-span-2">
                <span className="block uppercase tracking-widest text-[10px] text-muted">URL</span>
                <input aria-label="https://…"
                  value={fExternalUrl}
                  onChange={(event) => setFExternalUrl(event.target.value)}
                  placeholder="https://…"
                  className="mt-1 w-full border border-card-border bg-[#060606] px-2 py-1.5 text-sm text-steel outline-none focus:border-chrome"
                />
              </label>
            )}
          </div>

          {saveError ? (
            <p className="mt-3 text-xs text-amber-100">{saveError}</p>
          ) : null}

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="border border-steel bg-steel px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-black transition-opacity disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="px-3 py-1.5 text-[11px] uppercase tracking-[0.2em] text-chrome hover:text-white font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      <section className="mt-6">
        {loading ? (
          <p className="text-xs text-muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-muted">
            Nothing here yet. Use {addLabel.toLowerCase()} to start.
          </p>
        ) : (
          <>
            {visualMode && imageItems.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {imageItems.map((item) => (
                  <ImageCard
                    key={item.id}
                    item={item}
                    onDelete={() => handleDelete(item)}
                  />
                ))}
              </div>
            ) : null}

            {(visualMode ? otherItems : items).length > 0 ? (
              <ul
                className={`${
                  visualMode && imageItems.length > 0 ? "mt-5" : ""
                } divide-y divide-card-border border-t border-card-border`}
              >
                {(visualMode ? otherItems : items).map((item) => (
                  <ListRow
                    key={item.id}
                    item={item}
                    showCategory={categories.length > 1}
                    onDelete={() => handleDelete(item)}
                  />
                ))}
              </ul>
            ) : null}
          </>
        )}
      </section>
    </AdminPaperPage>
  );
}

function ImageCard({
  item,
  onDelete,
}: {
  item: ReferenceItem;
  onDelete: () => void;
}) {
  return (
    <figure className="group relative border border-card-border bg-card">
      {item.fileUrl ? (
        <a
          href={item.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block aspect-video bg-black"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.fileUrl}
            alt={item.title}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        </a>
      ) : null}
      <figcaption className="flex items-start justify-between gap-2 border-t border-card-border px-2 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-[11px] text-steel">{item.title}</p>
          {item.sourceAttribution ? (
            <p className="truncate text-[10px] text-muted">{item.sourceAttribution}</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onDelete}
          className="opacity-0 transition-opacity group-hover:opacity-100 text-[10px] uppercase tracking-widest text-muted hover:text-white"
        >
          Delete
        </button>
      </figcaption>
    </figure>
  );
}

function ListRow({
  item,
  showCategory,
  onDelete,
}: {
  item: ReferenceItem;
  showCategory: boolean;
  onDelete: () => void;
}) {
  const href = item.externalUrl ?? item.fileUrl;
  return (
    <li className="grid gap-2 py-3 text-sm md:grid-cols-[minmax(0,1fr)_160px] md:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-steel">{item.title}</span>
          {showCategory ? (
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {item.category.toLowerCase()}
            </span>
          ) : null}
        </div>
        {item.description ? (
          <p className="mt-1 text-xs text-chrome whitespace-pre-wrap">{item.description}</p>
        ) : null}
        {item.sourceAttribution ? (
          <p className="mt-1 text-[11px] text-muted">{item.sourceAttribution}</p>
        ) : null}
      </div>
      <div className="flex items-center gap-3 text-[11px] md:justify-end">
        <span className="text-muted">{formatAdminDate(item.updatedAt, { month: "short", day: "numeric" })}</span>
        {href ? (
          <LocalResourceLink
            href={href}
            target="_self"
            className="uppercase tracking-widest text-steel hover:text-white font-[family-name:var(--font-heading)]"
          >
            Open
          </LocalResourceLink>
        ) : null}
        <button
          type="button"
          onClick={onDelete}
          className="uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]"
        >
          Delete
        </button>
      </div>
    </li>
  );
}
