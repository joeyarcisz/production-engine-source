"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { TAX_CLASSIFICATION_OPTIONS } from "@/lib/tax-classification";
import { W9_MAX_FILE_SIZE } from "@/lib/w9-upload-policy";

/**
 * A phone photo of a W-9 is often bigger than the upload ceiling. Redraw it as
 * a JPEG, stepping the size and quality down until it fits. Anything the
 * browser cannot decode (a PDF, HEIC outside Safari) comes back unchanged and
 * the size check reports it.
 */
async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= W9_MAX_FILE_SIZE || !file.type.startsWith("image/")) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  const baseName = file.name.replace(/\.[^.]+$/, "") || "w9";
  for (const [edge, quality] of [[2400, 0.85], [2000, 0.8], [1600, 0.75], [1280, 0.7]] as const) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size <= W9_MAX_FILE_SIZE) {
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    }
  }
  return file;
}

export default function W9UploadForm({
  token,
  recipientName,
}: {
  token: string;
  recipientName: string | null;
}) {
  const [uploadedByName, setUploadedByName] = useState(recipientName ?? "");
  const [taxClassification, setTaxClassification] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<"idle" | "uploading" | "received">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!uploadedByName.trim()) {
      setError("Add your name before uploading.");
      return;
    }
    if (!taxClassification) {
      setError("Choose the tax classification you checked on your W-9 (line 3a).");
      return;
    }
    if (!file) {
      setError("Choose your completed W-9 file.");
      return;
    }

    setStatus("uploading");
    try {
      const upload = await shrinkPhoto(file);
      if (upload.size > W9_MAX_FILE_SIZE) {
        throw new ApiMessageError(
          "That file is over 4MB. Take a smaller photo or upload a PDF.",
        );
      }
      const body = new FormData();
      body.set("uploadedByName", uploadedByName.trim());
      body.set("taxClassification", taxClassification);
      body.set("file", upload);
      const response = await fetch(`/api/w9/${token}/upload`, {
        method: "POST",
        body,
      });
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(
            response,
            "The upload did not go through. Please try again.",
          ),
        );
      }
      setStatus("received");
    } catch (err) {
      setStatus("idle");
      setError(
        displayErrorMessage(
          err,
          "The upload did not go through. Check your connection and try again.",
        ),
      );
    }
  }

  if (status === "received") {
    return (
      <div className="border border-green-800/60 bg-green-950/20 px-4 py-4">
        <h1 className="font-heading text-xl uppercase tracking-widest text-green-300">
          W-9 received
        </h1>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error ? (
        <div className="border border-red-900/70 bg-red-950/30 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      ) : null}

      <div>
        <label className="mb-1.5 block text-[11px] uppercase tracking-widest text-muted">
          Name
        </label>
        <input
          value={uploadedByName}
          onChange={(event) => setUploadedByName(event.target.value)}
          className="w-full border border-card-border bg-black px-3 py-2 text-sm text-steel outline-none focus:border-steel"
          autoComplete="name"
        />
      </div>

      <div>
        <label
          htmlFor="w9-tax-classification"
          className="mb-1.5 block text-[11px] uppercase tracking-widest text-muted"
        >
          Tax classification
        </label>
        <select
          id="w9-tax-classification"
          value={taxClassification}
          onChange={(event) => setTaxClassification(event.target.value)}
          className="min-h-11 w-full border border-card-border bg-black px-3 py-2 text-sm text-steel outline-none focus:border-steel"
        >
          <option value="">Choose the box you checked on line 3a</option>
          {TAX_CLASSIFICATION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="mb-1.5 block text-[11px] uppercase tracking-widest text-muted">
          Completed W-9
        </label>
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.heic,.heif"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="block w-full cursor-pointer border border-card-border bg-black text-sm text-steel file:mr-3 file:border-0 file:bg-steel file:px-3 file:py-2 file:text-sm file:font-bold file:text-black"
        />
        <p className="mt-1 text-xs text-muted">PDF or a photo of the signed form. Big photos are shrunk to fit.</p>
      </div>

      <button
        type="submit"
        disabled={status === "uploading"}
        className="inline-flex min-h-11 items-center justify-center bg-steel px-4 py-2 text-sm font-bold uppercase tracking-widest text-black transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {status === "uploading" ? "Uploading..." : "Upload W-9"}
      </button>
    </form>
  );
}
