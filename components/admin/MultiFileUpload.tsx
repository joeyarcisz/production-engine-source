"use client";

import { useState, useCallback, useRef } from "react";
import { uploadLinkedFile } from "@/lib/private-blob-upload-client";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";

export interface MultiUploadResult {
  url: string;
  width: number;
  height: number;
  fileName: string;
}

interface MultiFileUploadProps {
  onUpload: (result: MultiUploadResult) => void;
  accept?: string;
  maxSizeMB?: number;
  label?: string;
  handleUploadUrl: string;
  disabled?: boolean;
  disabledReason?: string;
}

interface FileState {
  id: string;
  name: string;
  status: "uploading" | "done" | "error";
  error?: string;
}

/**
 * Read an image file and return its natural width/height. Used so we can
 * store dimensions alongside the URL, which lets next/image render without
 * layout shift.
 */
function readImageDimensions(
  file: File
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    // Use window.Image explicitly so this file is safe to import next/image
    // alongside the DOM Image constructor without a naming collision.
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to read image dimensions"));
    };
    img.src = objectUrl;
  });
}

export default function MultiFileUpload({
  onUpload,
  accept = "image/jpeg,image/png,image/webp,image/gif",
  maxSizeMB = 10,
  label = "Drop photos here or click to upload",
  handleUploadUrl,
  disabled = false,
  disabledReason,
}: MultiFileUploadProps) {
  const [dragOver, setDragOver] = useState(false);
  const [files, setFiles] = useState<FileState[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    async (fileList: FileList) => {
      const batch = Array.from(fileList);
      const newStates: FileState[] = batch.map((f) => ({
        id: `${Date.now()}-${f.name}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name,
        status: "uploading",
      }));
      setFiles((prev) => [...prev, ...newStates]);

      await Promise.all(
        batch.map(async (file, idx) => {
          const fileId = newStates[idx].id;
          try {
            if (file.size > maxSizeMB * 1024 * 1024) {
              throw new ApiMessageError(`File too large (max ${maxSizeMB}MB)`);
            }
            const { width, height } = await readImageDimensions(file);
            const blob = await uploadLinkedFile(file, file.name, {
              handleUploadUrl,
            });
            onUpload({
              url: blob.url,
              width,
              height,
              fileName: file.name,
            });
            setFiles((prev) =>
              prev.map((f) =>
                f.id === fileId ? { ...f, status: "done" } : f
              )
            );
          } catch (err) {
            const message = displayErrorMessage(
              err,
              "The upload did not complete. Try again.",
            );
            setFiles((prev) =>
              prev.map((f) =>
                f.id === fileId ? { ...f, status: "error", error: message } : f
              )
            );
          }
        })
      );

      // Clear done entries after a short delay so the user sees feedback
      // but the list doesn't grow unboundedly across multiple batches.
      window.setTimeout(() => {
        setFiles((prev) => prev.filter((f) => f.status !== "done"));
      }, 1500);
    },
    [handleUploadUrl, maxSizeMB, onUpload]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (disabled) return;
      if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
    },
    [handleFiles, disabled]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) handleFiles(e.target.files);
      if (inputRef.current) inputRef.current.value = "";
    },
    [handleFiles]
  );

  const uploadingCount = files.filter((f) => f.status === "uploading").length;
  const errors = files.filter((f) => f.status === "error");

  return (
    <div className="space-y-2">
      <div
        className={`relative border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
          disabled
            ? "border-card-border opacity-50 cursor-not-allowed"
            : dragOver
              ? "border-steel bg-steel/5 cursor-pointer"
              : "border-card-border hover:border-muted cursor-pointer"
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => !disabled && inputRef.current?.click()}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple
          onChange={handleChange}
          className="hidden"
          disabled={disabled}
        />
        <div className="text-sm text-muted">
          {disabled
            ? disabledReason ?? "Upload disabled"
            : uploadingCount > 0
              ? `Uploading ${uploadingCount} photo${uploadingCount === 1 ? "" : "s"}...`
              : label}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="text-xs text-red-400 space-y-0.5">
          {errors.map((f) => (
            <div key={f.id}>
              {f.name}: {f.error}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

