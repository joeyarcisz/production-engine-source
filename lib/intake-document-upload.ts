import { z } from "zod";

export const INTAKE_DOCUMENT_MAX_FILE_SIZE = 50 * 1024 * 1024;
export const INTAKE_DOCUMENT_MAX_FILES = 12;
export const INTAKE_DOCUMENT_MAX_BATCH_SIZE = 200 * 1024 * 1024;

const uploadSessionPattern = /^[a-zA-Z0-9_-]{8,96}$/;
const uploadClientIdPattern = /^[a-zA-Z0-9_-]{8,96}$/;

export const intakeUploadSessionIdSchema = z
  .string()
  .trim()
  .regex(uploadSessionPattern, "Upload session is invalid");

export const intakeUploadClientIdSchema = z
  .string()
  .trim()
  .regex(uploadClientIdPattern, "Upload file id is invalid");

export const intakeUploadFileRequestSchema = z.object({
  clientId: intakeUploadClientIdSchema,
  name: z.string().min(1).max(255),
  size: z.number().int().positive().max(INTAKE_DOCUMENT_MAX_FILE_SIZE),
  contentType: z.string().max(200).optional().default("application/octet-stream"),
});

export const intakeUploadDescriptorSchema = z.object({
  clientId: intakeUploadClientIdSchema,
  filename: z.string().min(1).max(180),
  requestedPathname: z.string().min(1).max(800),
  pathname: z.string().min(1).max(900),
  url: z.string().url().max(2000),
  contentType: z.string().max(200),
  size: z.number().int().positive().max(INTAKE_DOCUMENT_MAX_FILE_SIZE),
});

export type IntakeUploadDescriptor = z.infer<typeof intakeUploadDescriptorSchema>;

export function getIntakeBlobToken() {
  return (
    process.env.INTAKE_BLOB_READ_WRITE_TOKEN?.trim() ||
    process.env.INTAKE_READ_WRITE_TOKEN?.trim() ||
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ||
    null
  );
}

export function sanitizeIntakeFilename(value: string): string {
  const filename = value.split(/[\\/]/).pop() ?? value;
  const clean = filename
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180);
  return clean || "intake-document";
}

export function buildIntakeBlobPath({
  tenantId,
  uploadSessionId,
  clientId,
  filename,
}: {
  tenantId: string;
  uploadSessionId: string;
  clientId: string;
  filename: string;
}) {
  const session = intakeUploadSessionIdSchema.parse(uploadSessionId);
  const fileId = intakeUploadClientIdSchema.parse(clientId);
  const safeFilename = sanitizeIntakeFilename(filename);
  return `intake-documents/${tenantId}/${session}/${fileId}-${safeFilename}`;
}

export function randomizedBlobPathMatches(actual: string, requested: string) {
  if (actual === requested) return true;
  const dot = requested.lastIndexOf(".");
  const stem = dot > requested.lastIndexOf("/") ? requested.slice(0, dot) : requested;
  const extension = dot > requested.lastIndexOf("/") ? requested.slice(dot) : "";
  if (!actual.startsWith(`${stem}-`) || !actual.endsWith(extension)) return false;
  const suffixEnd = extension ? actual.length - extension.length : actual.length;
  const suffix = actual.slice(stem.length + 1, suffixEnd);
  return suffix.length >= 6 && suffix.length <= 64 && /^[a-zA-Z0-9]+$/.test(suffix);
}

export function intakeBlobUrlsMatch(actual: string, expected: string) {
  try {
    const actualUrl = new URL(actual);
    const expectedUrl = new URL(expected);
    return (
      actualUrl.protocol === "https:" &&
      expectedUrl.protocol === "https:" &&
      actualUrl.username === "" &&
      actualUrl.password === "" &&
      expectedUrl.username === "" &&
      expectedUrl.password === "" &&
      actualUrl.hostname === expectedUrl.hostname &&
      actualUrl.port === expectedUrl.port &&
      actualUrl.pathname === expectedUrl.pathname &&
      actualUrl.search === expectedUrl.search &&
      actualUrl.hash === expectedUrl.hash
    );
  } catch {
    return false;
  }
}
