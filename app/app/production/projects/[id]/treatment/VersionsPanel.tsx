"use client";

import { useState } from "react";
import { adminJson, adminErrorMessage } from "@/lib/admin-fetch";
import type { TreatmentVersionRow, TreatmentWithSlides } from "./TreatmentBuilderClient";
import styles from "./TreatmentWorkspace.module.css";

interface Props {
  projectId: string;
  versions: TreatmentVersionRow[];
  activeTreatmentId: string;
  activeFingerprint?: string;
  disabled?: boolean;
  /** False on a closed job: opening a saved version stays allowed, cloning does not. */
  allowClone?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onBeforeOpen?: () => boolean | Promise<boolean>;
  onOpened: (treatment: TreatmentWithSlides) => void;
  onCloned: (treatment: TreatmentWithSlides, summary: TreatmentVersionRow) => void;
}

const STATUS_LABEL: Record<TreatmentVersionRow["status"], string> = {
  DRAFT: "Draft", SUBMITTED: "With client", REVISION_REQUESTED: "Revision requested",
  APPROVED: "Approved", SUPERSEDED: "Replaced",
};

export default function VersionsPanel({ projectId, versions, activeTreatmentId, activeFingerprint, disabled = false, allowClone = true, onBusyChange, onBeforeOpen, onOpened, onCloned }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = async (id: string) => {
    if (disabled || busy || await onBeforeOpen?.() === false) return;
    setBusy(id); setError(null);
    onBusyChange?.(true);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment/${id}`,
        { method: "GET", cache: "no-store" },
        "This saved version could not be opened. Try again.",
      );
      onOpened(result.treatment);
    } catch (caught) { setError(adminErrorMessage(caught, "This saved version could not be opened. Try again.")); }
    finally { setBusy(null); onBusyChange?.(false); }
  };

  const clone = async () => {
    if (disabled || !allowClone || busy || !activeFingerprint || await onBeforeOpen?.() === false) return;
    setBusy("clone"); setError(null);
    onBusyChange?.(true);
    try {
      const result = await adminJson<{ treatment: TreatmentWithSlides }>(
        `/api/production/projects/${projectId}/treatment`,
        {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ baseTreatmentId: activeTreatmentId, baseFingerprint: activeFingerprint }),
        },
        "This version could not be copied. Open it again to load the latest saved changes, then retry.",
      );
      onCloned(result.treatment, {
        id: result.treatment.id, version: result.treatment.version, title: result.treatment.title,
        status: result.treatment.status, createdAt: result.treatment.createdAt,
        updatedAt: result.treatment.updatedAt, createdBy: result.treatment.createdBy,
        files: result.treatment.files ?? [],
      });
    } catch (caught) { setError(adminErrorMessage(caught, "The new draft could not be created. Try again.")); }
    finally { setBusy(null); onBusyChange?.(false); }
  };

  const active = versions.find((row) => row.id === activeTreatmentId);
  return (
    <section className={styles.panel} aria-label="Treatment version history">
      <div className={styles.pageToolbar}>
        <div><h2 className={styles.panelHeading}>Version history</h2><p className={styles.help}>{allowClone ? "Open any saved treatment. Copy a version when you want a new draft with the same words, images and attachments." : "Open any saved treatment."}</p></div>
        {allowClone ? <button type="button" className={styles.button} onClick={() => void clone()} disabled={disabled || Boolean(busy) || !activeFingerprint}>{busy === "clone" ? "Copying…" : `Copy version ${active?.version ?? ""} to a new draft`}</button> : null}
      </div>
      {error ? <p role="alert" className={styles.errorBox}>{error}</p> : null}
      <ol className={styles.versionList}>
        {versions.map((row) => (
          <li key={row.id} className={styles.versionRow} data-active={row.id === activeTreatmentId}>
            <div className={styles.versionRowTitle}>
              <div><h3>Version {row.version} · {row.title}</h3><p>{STATUS_LABEL[row.status]}{row.id === activeTreatmentId ? " · Open now" : ""}</p><p>Saved {new Date(row.updatedAt).toLocaleString()} by {row.createdBy}</p></div>
              <button type="button" className={styles.button} disabled={disabled || Boolean(busy)} onClick={() => void open(row.id)} aria-label={`Open version ${row.version}`}>{busy === row.id ? "Opening…" : "Open version"}</button>
            </div>
            {row.files.length ? <div className={styles.legacyFiles}>{row.files.map((file) => <a key={file.id} href={file.fileUrl} target="_blank" rel="noopener noreferrer">{file.fileName} · {formatFileSize(file.fileSize)}</a>)}</div> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
