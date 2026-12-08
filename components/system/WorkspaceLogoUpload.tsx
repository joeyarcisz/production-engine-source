"use client";

import { useRef, useState } from "react";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";
import { trimImageBorders } from "@/lib/trim-image";

const MAX_LOGO_SIZE = 4 * 1024 * 1024;
const SUPPORTED_LOGO_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export function WorkspaceLogoUpload({
  hasLogo,
  disabled,
  onUpload,
  onUploadingChange,
}: {
  hasLogo: boolean;
  disabled: boolean;
  onUpload: (url: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function handleFile(rawFile: File) {
    setError("");
    setStatus("");
    if (!SUPPORTED_LOGO_TYPES.has(rawFile.type)) {
      setError("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (rawFile.size > MAX_LOGO_SIZE) {
      setError("Logo must be 4 MB or smaller.");
      return;
    }

    setUploading(true);
    onUploadingChange?.(true);
    try {
      const file = await trimImageBorders(rawFile);
      if (!SUPPORTED_LOGO_TYPES.has(file.type) || file.size > MAX_LOGO_SIZE) {
        throw new Error("The processed logo is not a supported file.");
      }
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/system/workspace/logo", {
        method: "POST",
        body,
      });
      const data = (await res.json().catch(() => null)) as
        | { url?: unknown; error?: unknown }
        | null;
      if (!res.ok || typeof data?.url !== "string") {
        throw typeof data?.error === "string"
          ? new ApiMessageError(data.error)
          : new Error("The logo upload did not complete.");
      }
      onUpload(data.url);
      setStatus("Logo uploaded and staged. Save workspace to publish it.");
    } catch (uploadError) {
      setError(
        displayErrorMessage(
          uploadError,
          "The logo upload did not complete. Try again.",
        ),
      );
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="workspace-logo-upload-control">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label={hasLogo ? "Replace company logo" : "Upload company logo"}
        aria-describedby="workspace-logo-upload-help workspace-logo-upload-status"
        disabled={disabled || uploading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />
      <div
        id="workspace-logo-upload-status"
        className="workspace-logo-upload-status"
        aria-live="polite"
      >
        {uploading ? "Uploading logo…" : status}
        {error ? <span role="alert">{error}</span> : null}
      </div>
    </div>
  );
}
