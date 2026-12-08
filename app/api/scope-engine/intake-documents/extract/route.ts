import { withTenantRoute } from "@/lib/route-tenant";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { IntakeStaging, Prisma } from "@prisma/client";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { reserveStoredBytes, UsageCapError } from "@/lib/billing/usage-caps";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { prisma } from "@/lib/prisma";
import {
  getIntakeBlobStore,
  intakeBlobKey,
  IntakeBlobStoreUnavailableError,
  putIntakeBlobAndPersist,
} from "@/lib/intake/blob-store";
import { detectContentType } from "@/lib/intake/content-detector";
import {
  extractDocumentArtifact,
  INTAKE_DOCUMENT_MAX_FILE_SIZE,
  INTAKE_DOCUMENT_MODEL,
  INTAKE_DOCUMENT_SCHEMA_VERSION,
  runDocumentIntakeExtraction,
  sanitizeIntakeFilename,
  type ExtractedDocumentArtifact,
  type IntakeCurrentFields,
} from "@/lib/intake-document-extraction";

export const maxDuration = 300;

function json(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function parseCurrentFields(value: FormDataEntryValue | null): IntakeCurrentFields {
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value) as IntakeCurrentFields;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: getSessionUserFromRequest replaces the donor cookie-token dance.
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const files = formData.getAll("files").filter((value): value is File => value instanceof File);
    if (files.length === 0) {
      return NextResponse.json({ error: "At least one file is required" }, { status: 400 });
    }
    if (files.length > 12) {
      return NextResponse.json({ error: "Upload 12 files or fewer per extraction run" }, { status: 400 });
    }

    const uploadSessionId =
      typeof formData.get("uploadSessionId") === "string" && String(formData.get("uploadSessionId")).trim()
        ? String(formData.get("uploadSessionId")).trim()
        : crypto.randomUUID();
    const currentFields = parseCurrentFields(formData.get("currentFields"));

    const staged: IntakeStaging[] = [];
    const artifacts: ExtractedDocumentArtifact[] = [];

    for (const file of files) {
      if (file.size <= 0) {
        return NextResponse.json({ error: `${file.name || "File"} is empty` }, { status: 400 });
      }
      if (file.size > INTAKE_DOCUMENT_MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `${file.name || "File"} exceeds the 50MB intake upload limit` },
          { status: 400 },
        );
      }

      const id = crypto.randomUUID();
      const filename = sanitizeIntakeFilename(file.name || "intake-document");
      const buffer = Buffer.from(await file.arrayBuffer());
      const mimeType = file.type || "application/octet-stream";
      const artifact = await extractDocumentArtifact({
        id,
        filename,
        mimeType,
        sizeBytes: file.size,
        buffer,
      });

      // PE seam: IntakeStaging requires the detect-on-bytes manifest columns
      // the donor model did not carry; classify the bytes with the repo's
      // single detector before the row is written.
      const manifest = await detectContentType(buffer, { filename });

      // PE seam: bytes go through the tenant-prefixed intake blob store
      // (tenant-prefixed unique key) instead of a raw @vercel/blob put; the row
      // stores the blob KEY, not a URL.
      const blobKey = intakeBlobKey(user.tenantId, manifest.sha256, filename);
      await reserveStoredBytes(user.tenantId, buffer.length);
      const row = await putIntakeBlobAndPersist({
        store: getIntakeBlobStore(),
        key: blobKey,
        bytes: buffer,
        contentType: mimeType,
        persist: () =>
          prisma.intakeStaging.create({
            data: {
              id,
              tenantId: user.tenantId,
              filename,
              declaredMime: mimeType,
              sizeBytes: file.size,
              sha256: artifact.sourceHash,
              blobKey,
              detector: manifest.detector,
              magikaLabel: manifest.label,
              magikaMime: manifest.mime,
              magikaScore: manifest.score,
              route: manifest.route,
              uploadSessionId,
              mimeType,
              sourceHash: artifact.sourceHash,
              blobUrl: blobKey,
              status: "uploaded",
              extractionStatus: artifact.extractionStatus,
              extractedText: artifact.text || null,
              extractedTables: json(artifact.tables),
              extractedSections: json(artifact.sections),
              qualityWarnings: json(artifact.qualityWarnings),
              extractionMetadata: json(artifact.metadata),
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              createdById: user.id,
            },
          }),
      });

      staged.push(row);
      artifacts.push(artifact);
    }

    const extraction = await runDocumentIntakeExtraction({ documents: artifacts, currentFields });
    const hasReadableSignals = extraction.output.fieldDrafts.length > 0;
    const status = !hasReadableSignals
      ? "manual_review"
      : extraction.validationErrors.length
        ? "needs_review"
        : "success";

    const run = await prisma.intakeExtractionRun.create({
      data: {
        tenantId: user.tenantId,
        stagingId: staged.length === 1 ? staged[0].id : null,
        converter: "document-intake-extraction",
        converterVersion: INTAKE_DOCUMENT_SCHEMA_VERSION,
        // PE seam: donor lowercase statuses map onto IntakeExtractionStatus;
        // needs_review has no dedicated PE value yet, so it lands honestly as
        // MANUAL_REVIEW (the donor string still goes back to the client).
        status: status === "success" ? "SUCCEEDED" : "MANUAL_REVIEW",
        uploadSessionId,
        createdById: user.id,
        schemaVersion: INTAKE_DOCUMENT_SCHEMA_VERSION,
        model: extraction.usedModel ? INTAKE_DOCUMENT_MODEL : null,
        inputDocuments: json(
          artifacts.map((artifact) => ({
            id: artifact.id,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
            sizeBytes: artifact.sizeBytes,
            sourceHash: artifact.sourceHash,
            extractionStatus: artifact.extractionStatus,
          })),
        ),
        outputDraft: json(extraction.output),
        conflicts: json(extraction.output.conflicts),
        observations: json(artifacts.flatMap((artifact) => artifact.observations)),
        diagnostics: json({
          validationErrors: extraction.validationErrors,
          unsupportedCount: artifacts.filter(
            (artifact) => artifact.extractionStatus !== "extracted",
          ).length,
        }),
        validationErrors: json(extraction.validationErrors),
        failedAttempts: json(extraction.failedAttempts),
        tokensIn: extraction.tokensIn,
        tokensOut: extraction.tokensOut,
        latencyMs: extraction.latencyMs,
        manifest: json({
          schemaVersion: INTAKE_DOCUMENT_SCHEMA_VERSION,
          model: extraction.usedModel ? INTAKE_DOCUMENT_MODEL : null,
          uploadSessionId,
          inputDocuments: artifacts.map((artifact) => ({
            id: artifact.id,
            filename: artifact.filename,
            mimeType: artifact.mimeType,
            sizeBytes: artifact.sizeBytes,
            sourceHash: artifact.sourceHash,
            extractionStatus: artifact.extractionStatus,
          })),
          outputDraft: extraction.output,
          conflicts: extraction.output.conflicts,
          observations: artifacts.flatMap((artifact) => artifact.observations),
          diagnostics: {
            validationErrors: extraction.validationErrors,
            unsupportedCount: artifacts.filter((artifact) => artifact.extractionStatus !== "extracted").length,
          },
          validationErrors: extraction.validationErrors,
          failedAttempts: extraction.failedAttempts,
          tokensIn: extraction.tokensIn,
          tokensOut: extraction.tokensOut,
          latencyMs: extraction.latencyMs,
        }),
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Extracted ${staged.length} intake document${staged.length === 1 ? "" : "s"}`,
        metadata: { uploadSessionId, extractionRunId: run.id, status },
      });
    } catch (activityError) {
      logError({ route: "POST /api/scope-engine/intake-documents/extract (activity)" }, activityError);
    }

    return NextResponse.json({
      uploadSessionId,
      extractionRunId: run.id,
      status,
      documents: staged.map((doc) => {
        const artifact = artifacts.find((candidate) => candidate.id === doc.id);
        return {
          id: doc.id,
          filename: doc.filename,
          mimeType: doc.declaredMime,
          sizeBytes: doc.sizeBytes,
          extractionStatus: artifact?.extractionStatus ?? "manual_review",
          warnings: artifact?.qualityWarnings ?? [],
        };
      }),
      fieldDrafts: extraction.output.fieldDrafts,
      parsedBrief: extraction.output.parsedBrief,
      summary: extraction.output.summary,
      conflicts: extraction.output.conflicts,
      diagnostics: {
        validationErrors: extraction.validationErrors,
        failedAttempts: extraction.failedAttempts,
        tokensIn: extraction.tokensIn,
        tokensOut: extraction.tokensOut,
        latencyMs: extraction.latencyMs,
      },
    });
  } catch (error) {
    logError({ route: "POST /api/scope-engine/intake-documents/extract" }, error);
    if (error instanceof IntakeBlobStoreUnavailableError || error instanceof UsageCapError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    const creditResponse = creditExhaustionResponse(error, "operator");
    if (creditResponse) return creditResponse;
    return NextResponse.json({ error: "Document extraction failed" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
