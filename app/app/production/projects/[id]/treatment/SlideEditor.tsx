"use client";

/** Optional direct page editing. The composed page remains the primary workspace. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminFetchError, adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import type { TreatmentManualDraft } from "@/lib/treatment-draft-recovery";
import styles from "./TreatmentWorkspace.module.css";
import type {
  TreatmentSlideRow,
  TreatmentWithSlides,
} from "./TreatmentBuilderClient";

interface Props {
  projectId: string;
  treatmentId: string;
  treatment: TreatmentWithSlides;
  slide: TreatmentSlideRow;
  onSlideUpdated: (slide: TreatmentSlideRow, treatment?: TreatmentWithSlides) => void;
  onTreatmentUpdated: (treatment: TreatmentWithSlides) => void;
  onDirtyChange?: (dirty: boolean) => void;
  initialDraft?: TreatmentManualDraft;
  onDraftChange?: (draft: TreatmentManualDraft) => void;
  disabled?: boolean;
  onConflict?: () => void;
}

type SlideFormState = TreatmentManualDraft["form"];
type CoverMetadata = NonNullable<TreatmentManualDraft["metadata"]>;

function fromTreatmentMetadata(treatment: TreatmentWithSlides): CoverMetadata {
  return {
    clientName: treatment.clientName ?? "", partnershipCredit: treatment.partnershipCredit ?? "",
    directorName: treatment.directorName ?? "", directorRole: treatment.directorRole ?? "", tagline: treatment.tagline ?? "",
  };
}

function fromSlide(slide: TreatmentSlideRow): SlideFormState {
  return {
    kicker: slide.kicker ?? "",
    heading: slide.heading ?? "",
    body: slide.body ?? "",
    content: (slide.content ?? {}) as Record<string, unknown>,
    backgroundImageUrl: slide.backgroundImageUrl,
    backgroundCropPosition: slide.backgroundCropPosition ?? "",
    overlayDirection: slide.overlayDirection ?? "",
    enabled: slide.enabled,
  };
}

const OVERLAY_OPTIONS = [
  { value: "", label: "None" },
  { value: "top", label: "Darken the top" },
  { value: "bottom", label: "Darken the bottom" },
  { value: "left", label: "Darken the left" },
  { value: "right", label: "Darken the right" },
];

export default function SlideEditor({
  projectId,
  treatmentId,
  treatment,
  slide,
  onSlideUpdated,
  onTreatmentUpdated,
  onDirtyChange,
  initialDraft,
  onDraftChange,
  disabled = false,
  onConflict,
}: Props) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [restored] = useState(() => initialDraft?.slideId === slide.id && initialDraft.slotKey === slide.slotKey && initialDraft.slideUpdatedAt === slide.updatedAt ? initialDraft : null);
  const [form, setForm] = useState<SlideFormState>(() => restored?.form ?? fromSlide(slide));
  const [dirty, setDirty] = useState(restored?.formDirty ?? false);
  const [saving, setSaving] = useState(false);
  const [metaDirty, setMetaDirty] = useState(restored?.metaDirty ?? false);
  const [metadata, setMetadata] = useState<CoverMetadata | null>(() => restored ? restored.metadata : slide.layoutType === "COVER" ? fromTreatmentMetadata(treatment) : null);
  const [error, setError] = useState<string | null>(null);
  const draftRef = useRef<TreatmentManualDraft>({ slideId: slide.id, slotKey: slide.slotKey, slideUpdatedAt: slide.updatedAt, form, metadata, formDirty: dirty, metaDirty });
  const publishDraft = useCallback((patch: Partial<TreatmentManualDraft>) => {
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    onDraftChange?.(next);
    onDirtyChange?.(next.formDirty || next.metaDirty);
  }, [onDraftChange, onDirtyChange]);
  const handleMetadataDraftChange = useCallback((next: CoverMetadata, changed: boolean) => {
    setMetadata(next);
    setMetaDirty(changed);
    publishDraft({ metadata: next, metaDirty: changed });
  }, [publishDraft]);

  useEffect(() => { onDirtyChange?.(dirty || metaDirty); }, [dirty, metaDirty, onDirtyChange]);

  const update = useCallback(<K extends keyof SlideFormState>(key: K, value: SlideFormState[K]) => {
    const next = { ...draftRef.current.form, [key]: value };
    publishDraft({ form: next, formDirty: true });
    setForm(next);
    setDirty(true);
  }, [publishDraft]);

  const updateContent = useCallback((next: Record<string, unknown>) => {
    const form = { ...draftRef.current.form, content: next };
    publishDraft({ form, formDirty: true });
    setForm(form);
    setDirty(true);
  }, [publishDraft]);

  const save = useCallback(async () => {
    if (disabled || saving || !treatment.fingerprint) return;
    setSaving(true);
    setError(null);
    try {
      const result = await adminJson<{ slide: TreatmentSlideRow; treatment?: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatmentId}/slides/${slide.slotKey}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            baseFingerprint: treatment.fingerprint,
            kicker: form.kicker.trim() || null,
            heading: form.heading.trim() || null,
            body: form.body.trim() || null,
            content: form.content,
            backgroundImageUrl: form.backgroundImageUrl,
            backgroundCropPosition: form.backgroundCropPosition.trim() || null,
            overlayDirection: form.overlayDirection || null,
            enabled: form.enabled,
          }),
        },
        "Could not save slide",
      );
      const savedForm = fromSlide(result.slide);
      publishDraft({ form: savedForm, formDirty: false, slideUpdatedAt: result.slide.updatedAt });
      setForm(savedForm);
      setDirty(false);
      onSlideUpdated({
        ...result.slide,
        content: (result.slide.content ?? {}) as Record<string, unknown>,
      }, result.treatment);
      toast.success("Page saved");
    } catch (err) {
      setError(adminErrorMessage(err, "The page could not be saved. Your edits are still here. Try again."));
      if (err instanceof AdminFetchError && err.status === 409) onConflict?.();
    } finally {
      setSaving(false);
    }
  }, [disabled, saving, treatment.fingerprint, form, projectId, treatmentId, slide.slotKey, onSlideUpdated, publishDraft, onConflict]);

  const clearSlot = useCallback(async () => {
    if (disabled || saving || !treatment.fingerprint) return;
    if (!await confirm({ title: "Clear this page?", message: "Clear the words and image on this page? This will also discard any unsaved page details.", confirmLabel: "Clear page", cancelLabel: "Keep editing", destructive: true })) return;
    setSaving(true);
    setError(null);
    try {
      const result = await adminJson<{ slide: TreatmentSlideRow; treatment?: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatmentId}/slides/${slide.slotKey}`,
        { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseFingerprint: treatment.fingerprint }) },
        "Could not clear slot",
      );
      const savedForm = fromSlide(result.slide);
      publishDraft({ form: savedForm, formDirty: false, slideUpdatedAt: result.slide.updatedAt });
      setForm(savedForm);
      setDirty(false);
      onSlideUpdated({
        ...result.slide,
        content: (result.slide.content ?? {}) as Record<string, unknown>,
      }, result.treatment);
      toast.success("Page cleared");
    } catch (err) {
      setError(adminErrorMessage(err, "The page could not be cleared. Try again."));
      if (err instanceof AdminFetchError && err.status === 409) onConflict?.();
    } finally { setSaving(false); }
  }, [disabled, saving, treatment.fingerprint, confirm, projectId, treatmentId, slide.slotKey, onSlideUpdated, publishDraft, onConflict]);

  return (
    <fieldset disabled={disabled || saving || !treatment.fingerprint} className="rounded-lg border border-card-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-card-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold capitalize text-steel">
            Edit page details
          </h2>
          <p className="text-xs text-chrome">Save changes to update the page above.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-chrome">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(event) => update("enabled", event.target.checked)}
              className="h-3.5 w-3.5"
            />
            Show in deck
          </label>
          <button
            type="button"
            onClick={clearSlot}
            className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
          >
            Clear page
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving || metaDirty}
            className="rounded bg-steel px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-steel disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving..." : dirty ? "Save page" : "Saved"}
          </button>
        </div>
      </header>

      {error ? <p role="alert" className={styles.errorBox}>{error}</p> : null}
      {metaDirty && dirty ? <p className="px-4 pt-3 text-sm text-chrome">Save the treatment credits below before saving the page.</p> : null}
      <div className="grid gap-6 px-4 py-4 lg:grid-cols-2">
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-chrome">
            Page words
          </h3>
          <Field label="Section label">
            <input
              type="text"
              value={form.kicker}
              maxLength={160}
              onChange={(event) => update("kicker", event.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Heading">
            <input
              type="text"
              value={form.heading}
              maxLength={400}
              onChange={(event) => update("heading", event.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Description">
            <textarea
              value={form.body}
              rows={4}
              maxLength={8000}
              onChange={(event) => update("body", event.target.value)}
              className={`${inputCls} resize-y`}
            />
          </Field>

          <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-chrome">
            Background image
          </h3>
          <div className="flex flex-col gap-2">
            {form.backgroundImageUrl ? (
              <div className="relative h-32 w-full overflow-hidden rounded border border-card-border bg-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={form.backgroundImageUrl}
                  alt="Page background"
                  className="h-full w-full object-cover"
                  style={{
                    objectPosition: form.backgroundCropPosition || "center center",
                  }}
                />
              </div>
            ) : (
              <p className="text-xs text-chrome">No image set.</p>
            )}
            <p className="text-xs text-chrome">Use Add page image above the preview to upload or replace the background.</p>
            {form.backgroundImageUrl ? (
              <button
                type="button"
                onClick={() => update("backgroundImageUrl", null)}
                className="self-start rounded border border-card-border px-2 py-1 text-xs text-steel hover:bg-card"
              >
                Remove image
              </button>
            ) : null}
            <Field label="Image framing">
              <select value={form.backgroundCropPosition} onChange={(event) => update("backgroundCropPosition", event.target.value)} className={inputCls}>
                {["", "center center", "left center", "right center", "center top", "center bottom"].includes(form.backgroundCropPosition) ? null : <option value={form.backgroundCropPosition}>Current framing</option>}
                <option value="">Automatic</option>
                <option value="center center">Center</option>
                <option value="left center">Keep the left side</option>
                <option value="right center">Keep the right side</option>
                <option value="center top">Keep the top</option>
                <option value="center bottom">Keep the bottom</option>
              </select>
            </Field>
            <Field label="Shade behind text">
              <select
                value={form.overlayDirection}
                onChange={(event) => update("overlayDirection", event.target.value)}
                className={inputCls}
              >
                {OVERLAY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-chrome">
            Page content
          </h3>
          <LayoutContentEditor
            layoutType={slide.layoutType}
            content={form.content}
            onChange={updateContent}
          />

          {slide.layoutType === "COVER" ? (
            <CoverTreatmentMeta
              projectId={projectId}
              treatment={treatment}
              initialMetadata={metadata}
              onDraftChange={handleMetadataDraftChange}
              onTreatmentUpdated={onTreatmentUpdated}
              onDirtyChange={setMetaDirty}
              disabled={disabled}
              onConflict={onConflict}
            />
          ) : null}
        </section>
      </div>
      {ConfirmDialogEl}
    </fieldset>
  );
}

const inputCls =
  "w-full rounded border border-card-border bg-card px-2 py-1.5 text-sm text-steel placeholder:text-chrome focus:border-amber-500 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60";

function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-chrome">{label}</span>
      <div className="mt-1">{children}</div>
      {hint ? <p className="mt-1 text-xs text-chrome">{hint}</p> : null}
    </label>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Layout-specific content editors
// ─────────────────────────────────────────────────────────────────────────

interface LayoutEditorProps {
  layoutType: TreatmentSlideRow["layoutType"];
  content: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}

function LayoutContentEditor({ layoutType, content, onChange }: LayoutEditorProps) {
  switch (layoutType) {
    case "COVER":
      return <CoverEditor content={content} onChange={onChange} />;
    case "STATS_COLUMN":
      return <StatsColumnEditor content={content} onChange={onChange} />;
    case "NUMBERED_LIST":
      return <NumberedListEditor content={content} onChange={onChange} />;
    case "TEST_ITEMS":
      return <TestItemsEditor content={content} onChange={onChange} />;
    case "THREE_COLUMN":
    case "LOCATION_THREE_COL":
      return <ThreeColumnEditor content={content} onChange={onChange} />;
    case "SCHEDULE_GRID":
      return <ScheduleGridEditor content={content} onChange={onChange} />;
    case "CLOSING":
      return <ClosingEditor content={content} onChange={onChange} />;
    default:
      return (
        <p className="text-xs text-chrome">
          Use the page words above to update this page.
        </p>
      );
  }
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function arr<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function CoverEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  return (
    <div className="space-y-3">
      <Field label="Title, line 1">
        <input
          type="text"
          value={str(content.titleTop)}
          onChange={(event) => onChange({ ...content, titleTop: event.target.value })}
          className={inputCls}
        />
      </Field>
      <Field label="Title, gold line">
        <input
          type="text"
          value={str(content.titleAccent)}
          onChange={(event) =>
            onChange({ ...content, titleAccent: event.target.value })
          }
          className={inputCls}
        />
      </Field>
      <Field label="Title, line 3">
        <input
          type="text"
          value={str(content.titleBottom)}
          onChange={(event) =>
            onChange({ ...content, titleBottom: event.target.value })
          }
          className={inputCls}
        />
      </Field>
      <Field label="Main subtitle">
        <input
          type="text"
          value={str(content.primaryTagline)}
          onChange={(event) =>
            onChange({ ...content, primaryTagline: event.target.value })
          }
          className={inputCls}
        />
      </Field>
      <Field label="Second subtitle">
        <input
          type="text"
          value={str(content.secondaryTagline)}
          onChange={(event) =>
            onChange({ ...content, secondaryTagline: event.target.value })
          }
          className={inputCls}
        />
      </Field>
    </div>
  );
}

interface StatRow {
  num: string;
  label: string;
}

function StatsColumnEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  const stats = arr<StatRow>(content.stats);
  const setStats = (next: StatRow[]) => onChange({ ...content, stats: next });
  return (
    <div className="space-y-2">
      {stats.map((row, idx) => (
        <div key={idx} className="grid grid-cols-[1fr_2fr_auto] gap-2">
          <input aria-label="Number"
            type="text"
            placeholder="Number"
            value={row.num ?? ""}
            onChange={(event) => {
              const next = [...stats];
              next[idx] = { ...row, num: event.target.value };
              setStats(next);
            }}
            className={inputCls}
          />
          <input aria-label="Label"
            type="text"
            placeholder="Label"
            value={row.label ?? ""}
            onChange={(event) => {
              const next = [...stats];
              next[idx] = { ...row, label: event.target.value };
              setStats(next);
            }}
            className={inputCls}
          />
          <button
            type="button"
            onClick={() => setStats(stats.filter((_, i) => i !== idx))}
            className="rounded border border-card-border px-2 text-xs text-steel hover:bg-card"
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setStats([...stats, { num: "", label: "" }])}
        className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
      >
        Add fact
      </button>
    </div>
  );
}

function NumberedListEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  const items = arr<string>(content.items);
  const setItems = (next: string[]) => onChange({ ...content, items: next });
  return (
    <div className="space-y-2">
      {items.map((value, idx) => (
        <div key={idx} className="flex items-start gap-2">
          <span className="pt-2 text-xs text-chrome">{idx + 1}.</span>
          <textarea
            value={value ?? ""}
            aria-label={`Item ${idx + 1}`}
            rows={2}
            onChange={(event) => {
              const next = [...items];
              next[idx] = event.target.value;
              setItems(next);
            }}
            className={`${inputCls} resize-y`}
          />
          <button
            type="button"
            onClick={() => setItems(items.filter((_, i) => i !== idx))}
            className="rounded border border-card-border px-2 text-xs text-steel hover:bg-card"
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setItems([...items, ""])}
        className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
      >
        Add item
      </button>
      <Field label="Tagline">
        <input
          type="text"
          value={str(content.tagline)}
          onChange={(event) => onChange({ ...content, tagline: event.target.value })}
          className={inputCls}
        />
      </Field>
    </div>
  );
}

interface TestRow {
  header: string;
  tagline?: string;
  desc: string;
}

function TestItemsEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  const items = arr<TestRow>(content.items);
  const setItems = (next: TestRow[]) => onChange({ ...content, items: next });
  return (
    <div className="space-y-3">
      {items.map((row, idx) => (
        <div key={idx} className="space-y-2 rounded border border-card-border p-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-chrome">Section {idx + 1}</span>
            <button
              type="button"
              onClick={() => setItems(items.filter((_, i) => i !== idx))}
              className="rounded border border-card-border px-2 text-xs text-steel hover:bg-card"
            >
              Remove
            </button>
          </div>
          <input aria-label="Header"
            type="text"
            placeholder="Header"
            value={row.header ?? ""}
            onChange={(event) => {
              const next = [...items];
              next[idx] = { ...row, header: event.target.value };
              setItems(next);
            }}
            className={inputCls}
          />
          <input aria-label="Tagline"
            type="text"
            placeholder="Tagline"
            value={row.tagline ?? ""}
            onChange={(event) => {
              const next = [...items];
              next[idx] = { ...row, tagline: event.target.value };
              setItems(next);
            }}
            className={inputCls}
          />
          <textarea aria-label="Description"
            placeholder="Description"
            value={row.desc ?? ""}
            rows={2}
            onChange={(event) => {
              const next = [...items];
              next[idx] = { ...row, desc: event.target.value };
              setItems(next);
            }}
            className={`${inputCls} resize-y`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => setItems([...items, { header: "", tagline: "", desc: "" }])}
        className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
      >
        Add section
      </button>
      <Field label="Safety note">
        <input
          type="text"
          value={str(content.safetyNote)}
          onChange={(event) =>
            onChange({ ...content, safetyNote: event.target.value })
          }
          className={inputCls}
        />
      </Field>
    </div>
  );
}

interface ColumnRow {
  title: string;
  text: string;
}

function ThreeColumnEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  const columns = arr<ColumnRow>(content.columns);
  const setColumns = (next: ColumnRow[]) => onChange({ ...content, columns: next });
  return (
    <div className="space-y-3">
      {columns.map((row, idx) => (
        <div key={idx} className="space-y-2 rounded border border-card-border p-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-chrome">Column {idx + 1}</span>
            <button
              type="button"
              onClick={() => setColumns(columns.filter((_, i) => i !== idx))}
              className="rounded border border-card-border px-2 text-xs text-steel hover:bg-card"
            >
              Remove
            </button>
          </div>
          <input aria-label="Title"
            type="text"
            placeholder="Title"
            value={row.title ?? ""}
            onChange={(event) => {
              const next = [...columns];
              next[idx] = { ...row, title: event.target.value };
              setColumns(next);
            }}
            className={inputCls}
          />
          <textarea aria-label="Text"
            placeholder="Text"
            value={row.text ?? ""}
            rows={3}
            onChange={(event) => {
              const next = [...columns];
              next[idx] = { ...row, text: event.target.value };
              setColumns(next);
            }}
            className={`${inputCls} resize-y`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => setColumns([...columns, { title: "", text: "" }])}
        className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
      >
        Add column
      </button>
    </div>
  );
}

interface ScheduleRow {
  title: string;
  date: string;
  desc: string;
}

function ScheduleGridEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  const prep = arr<ScheduleRow>(content.prep);
  const shoot = arr<ScheduleRow>(content.shoot);
  const setPrep = (next: ScheduleRow[]) => onChange({ ...content, prep: next });
  const setShoot = (next: ScheduleRow[]) => onChange({ ...content, shoot: next });

  const renderRows = (
    rows: ScheduleRow[],
    setRows: (next: ScheduleRow[]) => void,
    label: string,
  ) => (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase text-chrome">{label}</h4>
      {rows.map((row, idx) => (
        <div key={idx} className="space-y-2 rounded border border-card-border p-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-chrome">
              {label} {idx + 1}
            </span>
            <button
              type="button"
              onClick={() => setRows(rows.filter((_, i) => i !== idx))}
              className="rounded border border-card-border px-2 text-xs text-steel hover:bg-card"
            >
              Remove
            </button>
          </div>
          <input aria-label="Title"
            type="text"
            placeholder="Title"
            value={row.title ?? ""}
            onChange={(event) => {
              const next = [...rows];
              next[idx] = { ...row, title: event.target.value };
              setRows(next);
            }}
            className={inputCls}
          />
          <input aria-label="Date (e.g. Mar 14)"
            type="text"
            placeholder="Date (e.g. Mar 14)"
            value={row.date ?? ""}
            onChange={(event) => {
              const next = [...rows];
              next[idx] = { ...row, date: event.target.value };
              setRows(next);
            }}
            className={inputCls}
          />
          <textarea aria-label="Description"
            placeholder="Description"
            value={row.desc ?? ""}
            rows={2}
            onChange={(event) => {
              const next = [...rows];
              next[idx] = { ...row, desc: event.target.value };
              setRows(next);
            }}
            className={`${inputCls} resize-y`}
          />
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows([...rows, { title: "", date: "", desc: "" }])}
        className="rounded border border-card-border px-3 py-1.5 text-xs text-steel hover:bg-card"
      >
        Add {label.toLowerCase()} row
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {renderRows(prep, setPrep, "Prep")}
      {renderRows(shoot, setShoot, "Shoot")}
      <Field label="Safety note">
        <input
          type="text"
          value={str(content.safetyNote)}
          onChange={(event) =>
            onChange({ ...content, safetyNote: event.target.value })
          }
          className={inputCls}
        />
      </Field>
    </div>
  );
}

function ClosingEditor({ content, onChange }: { content: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void; }) {
  return (
    <div className="space-y-3">
      <Field label="Closing heading">
        <input
          type="text"
          value={str(content.closingHeading)}
          onChange={(event) =>
            onChange({ ...content, closingHeading: event.target.value })
          }
          className={inputCls}
        />
      </Field>
      <Field label="Closing heading (line 2)">
        <input
          type="text"
          value={str(content.closingHeadingLine2)}
          onChange={(event) =>
            onChange({ ...content, closingHeadingLine2: event.target.value })
          }
          className={inputCls}
        />
      </Field>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Treatment-level metadata (rendered on the COVER slide editor)
// ─────────────────────────────────────────────────────────────────────────

interface CoverMetaProps {
  projectId: string;
  treatment: TreatmentWithSlides;
  onTreatmentUpdated: (treatment: TreatmentWithSlides) => void;
  onDirtyChange: (dirty: boolean) => void;
  initialMetadata?: CoverMetadata | null;
  onDraftChange?: (metadata: CoverMetadata, dirty: boolean) => void;
  disabled?: boolean;
  onConflict?: () => void;
}

function CoverTreatmentMeta({ projectId, treatment, onTreatmentUpdated, onDirtyChange, initialMetadata, onDraftChange, disabled = false, onConflict }: CoverMetaProps) {
  const [metadata, setMetadata] = useState(() => initialMetadata ?? fromTreatmentMetadata(treatment));
  const metadataRef = useRef(metadata);
  const { clientName, partnershipCredit, directorName, directorRole, tagline } = metadata;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initial = useMemo(
    () => ({
      clientName: treatment.clientName ?? "",
      partnershipCredit: treatment.partnershipCredit ?? "",
      directorName: treatment.directorName ?? "",
      directorRole: treatment.directorRole ?? "",
      tagline: treatment.tagline ?? "",
    }),
    [treatment],
  );
  const dirty =
    initial.clientName !== clientName ||
    initial.partnershipCredit !== partnershipCredit ||
    initial.directorName !== directorName ||
    initial.directorRole !== directorRole ||
    initial.tagline !== tagline;

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const updateMetadata = (key: keyof CoverMetadata, value: string) => {
    const next = { ...metadataRef.current, [key]: value };
    metadataRef.current = next;
    setMetadata(next);
    const changed = (Object.keys(next) as Array<keyof CoverMetadata>).some((field) => next[field] !== initial[field]);
    onDraftChange?.(next, changed);
    onDirtyChange(changed);
  };

  const save = async () => {
    if (disabled || saving || !treatment.fingerprint) return;
    setSaving(true);
    setError(null);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${treatment.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            baseFingerprint: treatment.fingerprint,
            clientName: clientName.trim() || null,
            partnershipCredit: partnershipCredit.trim() || null,
            directorName: directorName.trim() || null,
            directorRole: directorRole.trim() || null,
            tagline: tagline.trim() || null,
          }),
        },
        "Could not save treatment metadata",
      );
      const savedMetadata = fromTreatmentMetadata(result.treatment);
      metadataRef.current = savedMetadata;
      setMetadata(savedMetadata);
      onDraftChange?.(savedMetadata, false);
      onDirtyChange(false);
      onTreatmentUpdated({
        ...result.treatment,
        slides: result.treatment.slides.map((s) => ({
          ...s,
          content: (s.content ?? {}) as Record<string, unknown>,
        })),
      });
      toast.success("Treatment credits saved");
    } catch (err) {
      setError(adminErrorMessage(err, "The treatment credits could not be saved. Your edits are still here. Try again."));
      if (err instanceof AdminFetchError && err.status === 409) onConflict?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset disabled={disabled || saving || !treatment.fingerprint} className="space-y-3 rounded border border-card-border bg-card p-3">
      {error ? <p role="alert" className={styles.errorBox}>{error}</p> : null}
      <h4 className="text-xs font-semibold uppercase tracking-wide text-chrome">
        Treatment credits
      </h4>
      <Field label="Client name (cover footer)">
        <input
          type="text"
          value={clientName}
          onChange={(event) => updateMetadata("clientName", event.target.value)}
          className={inputCls}
        />
      </Field>
      <Field label="Partnership credit">
        <input
          type="text"
          value={partnershipCredit}
          onChange={(event) => updateMetadata("partnershipCredit", event.target.value)}
          className={inputCls}
        />
      </Field>
      <Field label="Director name">
        <input
          type="text"
          value={directorName}
          onChange={(event) => updateMetadata("directorName", event.target.value)}
          className={inputCls}
        />
      </Field>
      <Field label="Director role">
        <input
          type="text"
          value={directorRole}
          onChange={(event) => updateMetadata("directorRole", event.target.value)}
          className={inputCls}
        />
      </Field>
      <Field label="Tagline">
        <input
          type="text"
          value={tagline}
          onChange={(event) => updateMetadata("tagline", event.target.value)}
          className={inputCls}
        />
      </Field>
      <button
        type="button"
        disabled={!dirty || saving}
        onClick={save}
        className="rounded bg-steel px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-steel disabled:cursor-not-allowed disabled:opacity-60"
      >
        {saving ? "Saving..." : "Save credits"}
      </button>
    </fieldset>
  );
}
