/**
 * Browser half of lib/private-blob-upload.ts. Every client upload goes through
 * here so each one lands private, under a pathname nobody else can collide
 * with: the server scopes its signed URL to exactly this pathname and never
 * overwrites, so the random id is what keeps two "cut.mp4" uploads apart.
 * lib/private-blob-paths.ts explains the two kinds.
 */
import type { PutBlobResult } from "@vercel/blob";
import { uploadPresigned } from "@vercel/blob/client";
import { linkedUploadHref, uploadPathname, type PrivateUploadKind } from "@/lib/private-blob-paths";

/**
 * The file's size rides in the client payload so a workspace with a storage
 * cap can reserve it before the URL is signed (lib/billing/usage-caps.ts).
 * Merged into whatever payload the caller sent, never replacing it. Kept in
 * step with UPLOAD_BYTES_KEY there; it is not imported because that module
 * reads the database and this one runs in the browser.
 */
function withDeclaredSize(clientPayload: string | undefined, size: number): string {
  let base: Record<string, unknown> = {};
  if (clientPayload) {
    try {
      const parsed: unknown = JSON.parse(clientPayload);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed as Record<string, unknown>;
      } else {
        return clientPayload;
      }
    } catch {
      return clientPayload;
    }
  }
  return JSON.stringify({ ...base, __uploadBytes: size });
}

export interface PrivateUploadClientOptions {
  handleUploadUrl: string;
  clientPayload?: string;
  contentType?: string;
  onUploadProgress?: (event: { loaded: number; total: number; percentage: number }) => void;
  abortSignal?: AbortSignal;
}

export function privateUploadPathname(fileName: string, kind: PrivateUploadKind = "proxied"): string {
  return uploadPathname(kind, crypto.randomUUID(), fileName);
}

/** A proxied upload: only a route that checks the row ever reads it back. */
export function uploadPrivateFile(
  file: File | Blob,
  fileName: string,
  options: PrivateUploadClientOptions,
): Promise<PutBlobResult> {
  return uploadPresigned(privateUploadPathname(fileName), file, {
    access: "private",
    ...options,
    clientPayload: withDeclaredSize(options.clientPayload, file.size),
  });
}

/**
 * A linked upload: the result's `url` and `downloadUrl` are the same-origin
 * link (/api/uploads/file/links/...), which is what callers store and render
 * in place of the public Blob URL they used to get.
 */
export async function uploadLinkedFile(
  file: File | Blob,
  fileName: string,
  options: PrivateUploadClientOptions,
): Promise<PutBlobResult> {
  const blob = await uploadPresigned(privateUploadPathname(fileName, "linked"), file, {
    access: "private",
    ...options,
    clientPayload: withDeclaredSize(options.clientPayload, file.size),
  });
  const href = linkedUploadHref(blob.pathname);
  return { ...blob, url: href, downloadUrl: `${href}?download=1` };
}
