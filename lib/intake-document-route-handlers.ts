/**
 * Direct-to-blob upload for New Intake, copied from GLM Admin.
 *
 * The donor keeps these two handlers beside its own `extractIntakeDocuments`
 * in one module. PE already carries that third handler, ported with its own
 * seams, inline in app/api/scope-engine/intake-documents/extract/route.ts:
 * PE's IntakeStaging requires the detect-on-bytes manifest columns the donor
 * model never had, and PE writes a tenant-prefixed blob KEY where the donor
 * writes a URL. Copying the donor's extract half here would be a second,
 * divergent writer of the same table.
 *
 * So this module is the donor's upload half, verbatim. Neither handler touches
 * Prisma: they mint and verify a Vercel Blob client token, which is what the
 * page's `upload()` call needs and what PE had no endpoint for.
 */
import crypto from "node:crypto";
import { del, get, head } from "@vercel/blob";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { z } from "zod";
import { logError, logWarn } from "@/lib/logger";
import { reserveUploadBytes, UsageCapError } from "@/lib/billing/usage-caps";
import {
  buildIntakeBlobPath,
  getIntakeBlobToken,
  INTAKE_DOCUMENT_MAX_BATCH_SIZE,
  INTAKE_DOCUMENT_MAX_FILES,
  INTAKE_DOCUMENT_MAX_FILE_SIZE,
  intakeBlobUrlsMatch,
  intakeUploadDescriptorSchema,
  intakeUploadFileRequestSchema,
  intakeUploadSessionIdSchema,
  randomizedBlobPathMatches,
  sanitizeIntakeFilename,
} from "@/lib/intake-document-upload";
import { zodMessage } from "@/lib/zod-message";

export interface IntakeRouteActor {
  id: string;
  tenantId: string;
}

const UploadPrepareSchema = z.object({
  uploadSessionId: intakeUploadSessionIdSchema.optional(),
  files: z.array(intakeUploadFileRequestSchema).min(1).max(INTAKE_DOCUMENT_MAX_FILES),
}).strict().superRefine((value, context) => {
  const total = value.files.reduce((sum, file) => sum + file.size, 0);
  if (total > INTAKE_DOCUMENT_MAX_BATCH_SIZE) {
    context.addIssue({ code: "custom", path: ["files"], message: "The selected files exceed the 200 MB batch limit" });
  }
});

const ClientPayloadSchema = z.object({
  uploadSessionId: intakeUploadSessionIdSchema,
  clientId: z.string().regex(/^[a-zA-Z0-9_-]{8,96}$/),
  filename: z.string().min(1).max(180),
  size: z.number().int().positive().max(INTAKE_DOCUMENT_MAX_FILE_SIZE),
  contentType: z.string().max(200),
}).strict();


function parsePayload(value: string | null | undefined): unknown {
  if (!value) return null;
  try { return JSON.parse(value) as unknown; } catch { return null; }
}

export async function prepareIntakeUpload(request: Request, actor: IntakeRouteActor) {
  const parsed = UploadPrepareSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: zodMessage(parsed.error, "Choose valid intake files") }, { status: 400 });
  const uploadSessionId = parsed.data.uploadSessionId ?? crypto.randomUUID();
  return Response.json({ uploadSessionId, files: parsed.data.files.map((file) => {
    const filename = sanitizeIntakeFilename(file.name);
    return { clientId: file.clientId, filename, pathname: buildIntakeBlobPath({ tenantId: actor.tenantId, uploadSessionId, clientId: file.clientId, filename }) };
  }) });
}

export async function handleIntakeUpload(request: Request, actor: IntakeRouteActor, route: string) {
  const token = getIntakeBlobToken();
  if (!token) return Response.json({ error: "Document upload is temporarily unavailable. Try again shortly." }, { status: 503 });
  try {
    const body = await request.json() as HandleUploadBody;
    const result = await handleUpload({ body, request, token,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const parsed = ClientPayloadSchema.safeParse(parsePayload(clientPayload));
        if (!parsed.success) throw new Error("Invalid upload request");
        const filename = sanitizeIntakeFilename(parsed.data.filename);
        const expected = buildIntakeBlobPath({ tenantId: actor.tenantId, uploadSessionId: parsed.data.uploadSessionId, clientId: parsed.data.clientId, filename });
        if (pathname !== expected) throw new Error("Invalid upload path");
        // A capped workspace reserves the declared size before the URL is signed.
        const maximumSizeInBytes = await reserveUploadBytes({ tenantId: actor.tenantId, declaredBytes: parsed.data.size, routeGrantBytes: INTAKE_DOCUMENT_MAX_FILE_SIZE }) ?? INTAKE_DOCUMENT_MAX_FILE_SIZE;
        return { addRandomSuffix: true, maximumSizeInBytes, tokenPayload: JSON.stringify({ ...parsed.data, filename, tenantId: actor.tenantId, createdById: actor.id, requestedPathname: expected }) };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const parsed = z.object({ tenantId: z.string(), createdById: z.string(), requestedPathname: z.string(), uploadSessionId: intakeUploadSessionIdSchema, clientId: z.string(), filename: z.string(), size: z.number().int().positive().max(INTAKE_DOCUMENT_MAX_FILE_SIZE), contentType: z.string() }).safeParse(parsePayload(tokenPayload));
        const tokenData = parsed.success ? parsed.data : null;
        let valid = false;
        if (tokenData) {
          try {
            valid = blob.pathname.startsWith(`intake-documents/${actor.tenantId}/`) && tokenData.tenantId === actor.tenantId && tokenData.createdById === actor.id && randomizedBlobPathMatches(blob.pathname, tokenData.requestedPathname) && intakeBlobUrlsMatch(blob.url, `https://${new URL(blob.url).host}/${blob.pathname}`);
            if (!valid) throw new Error("Blob completion metadata did not match the upload token");
            const metadata = await head(blob.url, { token });
            valid = metadata.size === tokenData.size && metadata.size > 0 && metadata.size <= INTAKE_DOCUMENT_MAX_FILE_SIZE;
          } catch { valid = false; }
        }
        if (!valid) { logWarn({ route, pathname: blob.pathname }, "Rejected intake upload completion metadata"); await del(blob.url, { token }).catch(() => {}); }
      },
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof UsageCapError) return Response.json({ error: error.message }, { status: error.httpStatus });
    const message = error instanceof Error ? error.message : "";
    if (message === "Invalid upload request" || message === "Invalid upload path") return Response.json({ error: message }, { status: 400 });
    logError({ route }, error); return Response.json({ error: "The document upload did not complete. Try again." }, { status: 500 });
  }
}

