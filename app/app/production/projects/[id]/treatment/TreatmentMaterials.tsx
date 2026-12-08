"use client";

import { useEffect, useRef, useState } from "react";
import { adminErrorMessage, adminJson } from "@/lib/admin-fetch";
import type { TreatmentImage, TreatmentSource } from "@/lib/treatment-agent-contract";
import { isTreatmentImage, prepareTreatmentImage, readTreatmentSource, TREATMENT_DOCUMENT_ACCEPT } from "@/lib/treatment-source-reader";
import styles from "./TreatmentWorkspace.module.css";

export const TREATMENT_IMAGE_DRAG_TYPE = "application/x-production-engine-treatment-image";

export function treatmentImageUrl(projectId: string, key: string) {
  return `/api/production/projects/${encodeURIComponent(projectId)}/treatment/assets?key=${encodeURIComponent(key)}`;
}

export async function uploadTreatmentImage(projectId: string, file: File): Promise<TreatmentImage> {
  const prepared = await prepareTreatmentImage(file);
  const body = new FormData();
  body.append("file", prepared);
  const result = await adminJson<{ image: TreatmentImage }>(
    `/api/production/projects/${encodeURIComponent(projectId)}/treatment/assets`,
    { method: "POST", body },
    "The image could not be uploaded. Keep this file and try again.",
  );
  return { ...result.image, name: file.name };
}

type FileJob = { id: string; file: File; status: "reading" | "uploading" | "error"; message: string };

interface Props {
  projectId: string;
  sources: TreatmentSource[];
  images: TreatmentImage[];
  disabled?: boolean;
  onSourceAdded: (source: TreatmentSource) => void;
  onImageAdded: (image: TreatmentImage) => void;
  onSourceRemoved: (id: string) => void;
  onImageRemoved: (id: string) => void;
  onStateChange: (state: { pending: boolean; errors: number }) => void;
  onImageSelected?: (image: TreatmentImage) => void;
}

export default function TreatmentMaterials({
  projectId, sources, images, disabled = false,
  onSourceAdded, onImageAdded, onSourceRemoved, onImageRemoved, onStateChange, onImageSelected,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const processing = useRef(false);
  const [jobs, setJobs] = useState<FileJob[]>([]);
  const [dragging, setDragging] = useState(false);
  const pending = jobs.some((job) => job.status !== "error");
  const errors = jobs.filter((job) => job.status === "error").length;

  useEffect(() => { onStateChange({ pending, errors }); }, [pending, errors, onStateChange]);

  const readFiles = async (files: File[], retryId?: string) => {
    if (disabled || processing.current || !files.length) return;
    processing.current = true;
    let sourceCount = sources.length;
    let imageCount = images.length;
    let sourceChars = sources.reduce((sum, source) => sum + source.text.length, 0);
    const incoming = files.map((file) => ({ id: retryId ?? crypto.randomUUID(), file, status: "reading" as const, message: "Waiting to read" }));
    setJobs((previous) => [...previous.filter((job) => job.id !== retryId), ...incoming]);
    for (const job of incoming) {
      const updateJob = (status: FileJob["status"], message: string) => setJobs((previous) => previous.map((item) => item.id === job.id ? { ...item, status, message } : item));
      try {
        if (isTreatmentImage(job.file)) {
          if (imageCount >= 8) throw new Error("You can add up to 8 reference images. Remove an image before trying again.");
          updateJob("uploading", "Preparing and uploading your image");
          const image = await uploadTreatmentImage(projectId, job.file);
          onImageAdded(image);
          imageCount++;
        } else {
          if (sourceCount >= 12) throw new Error("You can add up to 12 documents. Remove a document before trying again.");
          const source = await readTreatmentSource(job.file, (message) => updateJob("reading", message));
          if (sourceChars + source.text.length > 120_000) throw new Error("These documents contain too much text for one treatment. Remove a document or add a shorter excerpt.");
          onSourceAdded(source);
          sourceCount++;
          sourceChars += source.text.length;
        }
        setJobs((previous) => previous.filter((item) => item.id !== job.id));
      } catch (error) {
        const message = error instanceof Error ? error.message : adminErrorMessage(error, "This file could not be read. Try again or paste its text.");
        updateJob("error", message);
      }
    }
    processing.current = false;
  };

  return (
    <div className={styles.materials}>
      <input
        ref={input} type="file" multiple accept={TREATMENT_DOCUMENT_ACCEPT}
        aria-label="Add briefs, notes and reference images" className={styles.fileInput}
        tabIndex={-1} disabled={disabled || pending}
        onChange={(event) => {
          void readFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      <button
        type="button" className={styles.dropZone} data-dragging={dragging}
        disabled={disabled || pending} onClick={() => input.current?.click()}
        onDragOver={(event) => { event.preventDefault(); if (!disabled && !pending) setDragging(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={(event) => {
          event.preventDefault(); setDragging(false);
          void readFiles(Array.from(event.dataTransfer.files));
        }}
      >
        <span className={styles.dropTitle}>Drop your brief and references here</span>
        <span className={styles.dropHelp}>or choose files</span>
        <span className={styles.dropHelp}>PDF, HTML, text, JPEG, PNG or WebP</span>
      </button>
      <p className={styles.help}>Documents are read on your device. PDF and HTML text up to 100 MB; images up to 50 MB. Add images separately to use them in the deck.</p>

      {jobs.length || sources.length ? (
        <ul className={styles.fileList}>
          {jobs.map((job) => (
            <li key={job.id} className={styles.fileRow}>
              <div className={styles.fileRowHeader}>
                <div><span className={styles.fileName}>{job.file.name}</span><span className={job.status === "error" ? styles.error : styles.fileState} role={job.status === "error" ? "alert" : "status"}>{job.message}</span></div>
                {job.status === "error" ? (
                  <div className={styles.actions}>
                    <button type="button" className={styles.quiet} disabled={disabled || pending} onClick={() => void readFiles([job.file], job.id)}>Retry</button>
                    <button type="button" className={styles.quiet} disabled={disabled || pending} onClick={() => setJobs((previous) => previous.filter((item) => item.id !== job.id))} aria-label={`Remove ${job.file.name}`}>Remove</button>
                  </div>
                ) : null}
              </div>
            </li>
          ))}
          {sources.map((source) => (
            <li key={source.id} className={styles.fileRow}>
              <div className={styles.fileRowHeader}>
                <div><span className={styles.fileName}>{source.name}</span><span className={styles.fileState}>Ready · {source.text.length.toLocaleString()} characters</span></div>
                <button type="button" className={styles.quiet} disabled={disabled || pending} onClick={() => onSourceRemoved(source.id)} aria-label={`Remove ${source.name}`}>Remove</button>
              </div>
              {source.warnings.map((warning, index) => <p key={index} className={styles.warning}>{warning}</p>)}
              <details><summary>Read extracted text</summary><pre className={styles.fileExcerpt}>{source.text}</pre></details>
            </li>
          ))}
        </ul>
      ) : null}

      {images.length ? (
        <div className={styles.imageList} aria-label="Reference images">
          {images.map((image) => (
            <div key={image.id} className={styles.imageItem} draggable={!disabled && Boolean(onImageSelected)} onDragStart={(event) => {
              event.dataTransfer.setData(TREATMENT_IMAGE_DRAG_TYPE, image.id);
              event.dataTransfer.effectAllowed = "copy";
            }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={treatmentImageUrl(projectId, image.key)} alt={image.name} draggable={false} />
              <div className={styles.imageCaption}>
                <span>{image.name}</span>
                <div className={styles.actions}>
                  {onImageSelected ? <button type="button" className={styles.quiet} disabled={disabled || pending} onClick={() => onImageSelected(image)} aria-label={`Use ${image.name} on this page`}>Use on page</button> : null}
                  <button type="button" className={styles.quiet} disabled={disabled || pending} onClick={() => onImageRemoved(image.id)} aria-label={`Remove ${image.name} from references`}>Remove</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
