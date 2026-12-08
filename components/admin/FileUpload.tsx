"use client";

import { useState, useCallback, useRef } from "react";
import { uploadLinkedFile, uploadPrivateFile } from "@/lib/private-blob-upload-client";
import { displayErrorMessage } from "@/lib/safe-error";

interface UploadResult {
  url: string;
  downloadUrl: string;
  fileName: string;
  fileType: string;
  fileSize: number;
}

interface FileUploadProps {
  onUpload: (result: UploadResult) => void;
  accept?: string;
  maxSizeMB?: number;
  label?: string;
  handleUploadUrl?: string;
  clientPayload?: string;
  /**
   * Both kinds land in the private store (lib/private-blob-paths.ts).
   * "public" (the default, for logos, references and other assets) returns
   * a same-origin link anyone holding it can read, as the public Blob URL
   * did; its route must call handlePrivateUpload with kind "linked".
   * "private" (e.g. project files) is read only through a route that checks
   * the row; its route uses the default kind.
   */
  access?: "public" | "private";
  /**
   * Optional client-side transform applied to the chosen file before the
   * size check and upload (e.g. trimming logo padding). Failures fall back
   * to the original file so a transform never blocks an upload.
   */
  preprocess?: (file: File) => Promise<File>;
  /**
   * Forwarded to the file input's `capture` attribute so a mobile browser
   * opens the camera directly instead of the file picker (receipt capture).
   * Omitted by default: most callers want the ordinary file picker.
   */
  capture?: "environment" | "user";
}

export default function FileUpload({
  onUpload,
  accept = "image/*,.pdf,.pptx,.docx,.xlsx",
  maxSizeMB = 50,
  label = "Drop file here or click to browse",
  handleUploadUrl,
  clientPayload,
  access = "public",
  preprocess,
  capture,
}: FileUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    async (rawFile: File) => {
      setError(null);

      // Optional client-side transform (e.g. logo trimming). Never let a
      // transform failure block the upload: fall back to the original file.
      let file = rawFile;
      if (preprocess) {
        try {
          file = await preprocess(rawFile);
        } catch {
          file = rawFile;
        }
      }

      if (file.size > maxSizeMB * 1024 * 1024) {
        setError(`File too large (max ${maxSizeMB}MB)`);
        return;
      }

      setUploading(true);
      try {
        // Inject actual file size into clientPayload if provided
        let finalPayload = clientPayload;
        if (clientPayload) {
          try {
            const parsed = JSON.parse(clientPayload);
            parsed.fileSize = file.size;
            finalPayload = JSON.stringify(parsed);
          } catch {
            finalPayload = clientPayload;
          }
        }

        const uploadOptions = {
          handleUploadUrl: handleUploadUrl || "/api/uploads",
          clientPayload: finalPayload || undefined,
        };
        const blob = access === "private"
          ? await uploadPrivateFile(file, file.name, uploadOptions)
          : await uploadLinkedFile(file, file.name, uploadOptions);

        onUpload({
          url: blob.url,
          downloadUrl: blob.downloadUrl,
          fileName: file.name,
          fileType: file.type,
          fileSize: file.size,
        });
      } catch (err) {
        setError(
          displayErrorMessage(err, "The upload did not complete. Try again."),
        );
      } finally {
        setUploading(false);
      }
    },
    [onUpload, maxSizeMB, handleUploadUrl, clientPayload, access, preprocess]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
      if (inputRef.current) inputRef.current.value = "";
    },
    [handleFile]
  );

  return (
    <div
      className={`relative border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
        dragOver
          ? "border-steel bg-steel/5"
          : "border-card-border hover:border-muted"
      } ${uploading ? "opacity-50 pointer-events-none" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        capture={capture}
        onChange={handleChange}
        className="hidden"
      />
      <div className="text-sm text-muted">
        {uploading ? (
          <span className="flex items-center justify-center gap-2">
            <svg
              className="animate-spin h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
            Uploading...
          </span>
        ) : (
          label
        )}
      </div>
      {error && <div className="text-xs text-red-400 mt-2">{error}</div>}
    </div>
  );
}
