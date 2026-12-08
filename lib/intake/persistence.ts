/**
 * TENANCY: read this before adding a caller.
 *
 * `args.stagingId` and `args.briefId` in this module ARE raw client-supplied
 * ids. They are safe only because the sole caller, `lib/intake/pipeline.ts`,
 * resolves both through a tenant-scoped `findFirst` before calling in
 * (pipeline.ts:177 and :416), so by the time they land in a `data:` block
 * here they have already been proven to belong to the caller's tenant.
 *
 * This file is on the `H5_SERVER_DERIVED_FILES` path allowlist in
 * `scripts/check-tenancy.mjs` for that reason and no other. A second caller
 * that skipped the pre-flight would reopen a cross-tenant write with NO static
 * diagnostic, because the allowlist suppresses the whole file. If you add one,
 * either launder the ids the same way pipeline.ts does, or guard them here
 * with `assertRelationTenantOrThrow` and take this file off the allowlist.
 *
 * Intake persistence (Phase 5 wire). Tenant-scoped DB operations for the
 * staged-intake pipeline:
 *
 *  - stageIntakeUpload / stageIntakePaste: detect-on-bytes FIRST (Magika
 *    manifest), then store bytes (tenant-prefixed blob for uploads, inline for
 *    pastes) and create the staging row.
 *  - recordExtractionRun: APPEND-ONLY, a re-run inserts a new row; nothing
 *    ever mutates a prior run.
 *  - consumeStaging: one-time consume, enforced atomically (the guarded
 *    updateMany wins exactly once).
 *  - appendScopeSnapshot: appends version N+1 and supersedes every prior live
 *    snapshot (forward supersededById FK + SUPERSEDED status) in one
 *    transaction.
 *
 * All queries run on the scoped client inside the caller's tenant scope.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { requireTenant } from "../tenant-context";
import { reserveStoredBytes } from "../billing/usage-caps";
import { detectContentType, type MagikaManifest } from "./content-detector";
import {
  getIntakeBlobStore,
  intakeBlobKey,
  putIntakeBlobAndPersist,
} from "./blob-store";
import type { ExtractionOutcome } from "./extract";

/** Larger extractions spill to the blob store instead of a DB column. */
const INLINE_TEXT_MAX_CHARS = 100_000;

export class StagingAlreadyConsumedError extends Error {
  constructor(stagingId: string) {
    super(`Intake staging ${stagingId} was already consumed by another brief.`);
    this.name = "StagingAlreadyConsumedError";
  }
}

/** Stage an uploaded file: detect on bytes, blob-store them, create the row. */
export async function stageIntakeUpload(args: {
  bytes: Uint8Array;
  filename: string;
  declaredMime?: string | null;
}) {
  const { tenantId } = requireTenant();
  const manifest = await detectContentType(args.bytes, { filename: args.filename });
  const blobKey = intakeBlobKey(tenantId, manifest.sha256, args.filename);
  await reserveStoredBytes(tenantId, args.bytes.byteLength);
  const staging = await putIntakeBlobAndPersist({
    store: getIntakeBlobStore(),
    key: blobKey,
    bytes: args.bytes,
    contentType: manifest.mime,
    persist: () =>
      prisma.intakeStaging.create({
        data: {
          tenantId,
          filename: args.filename,
          declaredMime: args.declaredMime ?? null,
          sizeBytes: args.bytes.byteLength,
          sha256: manifest.sha256,
          blobKey,
          detector: manifest.detector,
          magikaLabel: manifest.label,
          magikaMime: manifest.mime,
          magikaScore: manifest.score,
          route: manifest.route,
        },
      }),
  });
  return { staging, manifest };
}

/** Stage pasted text: detect on its bytes, keep the content inline. */
export async function stageIntakePaste(args: { text: string }) {
  const { tenantId } = requireTenant();
  const bytes = new TextEncoder().encode(args.text);
  const manifest = await detectContentType(bytes);
  const staging = await prisma.intakeStaging.create({
    data: {
      tenantId,
      sizeBytes: bytes.byteLength,
      sha256: manifest.sha256,
      inlineText: args.text,
      detector: manifest.detector,
      magikaLabel: manifest.label,
      magikaMime: manifest.mime,
      magikaScore: manifest.score,
      route: manifest.route,
    },
  });
  return { staging, manifest };
}

/** Load the staged raw bytes back (inline or from the tenant-prefixed blob). */
export async function loadStagingBytes(staging: {
  inlineText: string | null;
  blobKey: string | null;
}): Promise<Uint8Array | null> {
  if (staging.inlineText != null) return new TextEncoder().encode(staging.inlineText);
  if (staging.blobKey) return getIntakeBlobStore().get(staging.blobKey);
  return null;
}

/** Rebuild the manifest a staging row was stamped with. */
export function manifestFromStaging(staging: {
  sha256: string;
  magikaLabel: string;
  magikaMime: string;
  magikaScore: number;
  route: "EXTRACT" | "QUARANTINE";
  detector: string;
}): MagikaManifest {
  return {
    sha256: staging.sha256,
    label: staging.magikaLabel,
    mime: staging.magikaMime,
    score: staging.magikaScore,
    route: staging.route,
    detector: staging.detector,
  };
}

/** Append-only: record one extraction attempt (never mutates a prior run). */
export async function recordExtractionRun(args: {
  stagingId: string;
  manifest: MagikaManifest;
  outcome: ExtractionOutcome;
}) {
  const { tenantId } = requireTenant();
  const { outcome } = args;

  let extractedText: string | null = null;
  let textBlobKey: string | null = null;
  let textSha256: string | null = null;
  let textBlobBytes: Uint8Array | null = null;
  if (outcome.text) {
    const textBytes = new TextEncoder().encode(outcome.text);
    const { sha256Hex } = await import("./content-detector");
    textSha256 = sha256Hex(textBytes);
    if (outcome.text.length <= INLINE_TEXT_MAX_CHARS) {
      extractedText = outcome.text;
    } else {
      textBlobKey = intakeBlobKey(tenantId, textSha256, "extracted.txt");
      textBlobBytes = textBytes;
    }
  }

  const persist = () =>
    prisma.intakeExtractionRun.create({
      data: {
        tenantId,
        stagingId: args.stagingId,
        converter: outcome.converter,
        converterVersion: outcome.converterVersion,
        status: outcome.status,
        extractedText,
        textBlobKey,
        sha256: textSha256,
        manifest: {
          magika: args.manifest,
          warnings: outcome.warnings,
          diagnostics: outcome.diagnostics,
        } as unknown as Prisma.InputJsonValue,
      },
    });

  if (textBlobKey && textBlobBytes) {
    await reserveStoredBytes(tenantId, textBlobBytes.byteLength);
    return putIntakeBlobAndPersist({
      store: getIntakeBlobStore(),
      key: textBlobKey,
      bytes: textBlobBytes,
      contentType: "text/plain",
      persist,
    });
  }
  return persist();
}

/**
 * One-time consume: atomically claim the staging row for a brief. The guarded
 * updateMany matches only while consumedByBriefId is NULL, so exactly one
 * caller ever wins; a second consume throws StagingAlreadyConsumedError.
 */
export async function consumeStaging(args: { stagingId: string; briefId: string }) {
  requireTenant();
  const claimed = await prisma.intakeStaging.updateMany({
    where: { id: args.stagingId, consumedByBriefId: null },
    data: { consumedByBriefId: args.briefId, consumedAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new StagingAlreadyConsumedError(args.stagingId);
  }
}

/**
 * Append scope-snapshot version N+1 and supersede every prior live snapshot
 * (READY or MANUAL_REVIEW → SUPERSEDED, forward FK to the new version) in one
 * transaction. Concurrent regenerations collide on the
 * [tenantId, briefId, version] unique instead of forking history.
 */
export async function appendScopeSnapshot(args: {
  briefId: string;
  status: "READY" | "MANUAL_REVIEW";
  payload: unknown;
  extractionRunId?: string | null;
  estimateId?: string | null;
}) {
  const { tenantId } = requireTenant();
  return prisma.$transaction(async (tx) => {
    const latest = await tx.scopeSnapshot.findFirst({
      where: { briefId: args.briefId },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;
    const snapshot = await tx.scopeSnapshot.create({
      data: {
        tenantId,
        briefId: args.briefId,
        version,
        status: args.status,
        payload: args.payload as Prisma.InputJsonValue,
        extractionRunId: args.extractionRunId ?? null,
        estimateId: args.estimateId ?? null,
      },
    });
    await tx.scopeSnapshot.updateMany({
      where: {
        briefId: args.briefId,
        id: { not: snapshot.id },
        status: { in: ["READY", "MANUAL_REVIEW"] },
      },
      data: { status: "SUPERSEDED", supersededById: snapshot.id },
    });
    return snapshot;
  });
}

/** The latest (live) snapshot for a brief, or null. */
export async function getLatestScopeSnapshot(briefId: string) {
  requireTenant();
  return prisma.scopeSnapshot.findFirst({
    where: { briefId },
    orderBy: { version: "desc" },
  });
}
