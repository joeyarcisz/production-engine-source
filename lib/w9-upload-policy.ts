/**
 * Upload policy for the PUBLIC W-9 endpoint (app/api/w9/[token]/upload).
 *
 * No session reaches this route: whoever holds the link supplies the file, its
 * name, and its content type. Treat all three as hostile. Kept free of Prisma
 * and env so it stays unit-testable and importable from the public page.
 */
/**
 * The file travels through a Vercel function, whose request body tops out at
 * 4.5MB, so the ceiling sits just under that. The upload page shrinks a larger
 * phone photo before sending it.
 */
export const W9_MAX_FILE_SIZE = 4 * 1024 * 1024;
export const W9_ALLOWED_CONTENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/heic",
  "image/heif",
] as const;

export type W9ContentType = (typeof W9_ALLOWED_CONTENT_TYPES)[number];

const W9_CONTENT_TYPE_BY_EXTENSION: Record<string, W9ContentType> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  heic: "image/heic",
  heif: "image/heif",
};

export function sanitizeW9FileName(value: string): string {
  const safe = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return safe || "w9-upload";
}

export function isAllowedW9ContentType(value: string): value is W9ContentType {
  return (W9_ALLOWED_CONTENT_TYPES as readonly string[]).includes(value);
}

/**
 * The content type to store, or null to reject.
 *
 * Checking only the browser-reported type let an empty `file.type` through
 * unchecked, so anything at all could be written into blob storage under a
 * name a producer would later open. The extension has to name a permitted
 * format, and a reported type has to agree with it.
 */
export function resolveW9ContentType(
  fileName: string,
  reportedContentType: string,
): W9ContentType | null {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const inferred = W9_CONTENT_TYPE_BY_EXTENSION[extension] ?? null;
  if (!inferred) return null;
  // Phones and some browsers report HEIC and PDFs as octet-stream; the
  // extension already names a permitted format, so trust it.
  if (!reportedContentType || reportedContentType === "application/octet-stream") {
    return inferred;
  }
  return reportedContentType === inferred ? reportedContentType : null;
}
