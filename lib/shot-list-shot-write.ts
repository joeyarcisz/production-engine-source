import {
  SHOT_INGEST_STATUSES,
  type ShotIngestStatus,
} from "@/lib/production-types";

const SHOT_INGEST_STATUS_SET = new Set<string>(SHOT_INGEST_STATUSES);

export interface PreparedShotCreateData {
  shotNumber: string;
  size: string | null;
  movement: string | null;
  angle: string | null;
  lens: string | null;
  frameRate: string | null;
  equipment: string | null;
  lighting: string | null;
  description: string;
  imageUrl: string | null;
  notes: string | null;
  estimatedDuration: number | null;
  locationId: string | null;
  blockingNotes: string | null;
  cameraPlacement: string | null;
  lightingPlotNotes: string | null;
  ingestStatus: ShotIngestStatus;
  sourceLabel: string | null;
  fileCount: number | null;
  missingMedia: boolean;
  ingestNotes: string | null;
  completed: boolean;
}

type PrepareShotResult =
  { ok: true; data: PreparedShotCreateData } | { ok: false; error: string };

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function trimNullable(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

export function parseNullableCount(value: unknown): number | null | "invalid" {
  if (value === undefined) return null;
  if (value === null || value === "") return null;
  const count = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(count) || count < 0) return "invalid";
  return count;
}

function parseNullableInteger(value: unknown): number | null | "invalid" {
  if (value === undefined) return null;
  if (value === null || value === "") return null;
  const count = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(count) || count < 0) return "invalid";
  return count;
}

/**
 * `locationId` is NOT read off the request here on purpose. It is a relation FK
 * onto the tenant-scoped Location model, and the Prisma extension never
 * validates FKs inside a write payload, so a foreign-tenant id would attach the
 * shot to another workspace's location. The CALLER must resolve it with
 * assertRelationTenant (lib/admin-auth) inside the caller's tenant and pass the
 * validated value in: making that a required argument is what keeps the
 * obligation from being forgotten at a new call site.
 */
export function prepareShotCreateData(
  value: unknown,
  validatedLocationId: string | null,
): PrepareShotResult {
  const body = objectValue(value);
  if (!body) {
    return { ok: false, error: "Invalid request body" };
  }

  const shotNumber = trimNullable(body.shotNumber);
  if (!shotNumber) {
    return { ok: false, error: "Shot number is required" };
  }

  const description = trimNullable(body.description);
  if (!description) {
    return { ok: false, error: "Description is required" };
  }

  const fileCount = parseNullableCount(body.fileCount);
  if (fileCount === "invalid") {
    return { ok: false, error: "File count must be a whole number" };
  }

  const estimatedDuration = parseNullableInteger(body.estimatedDuration);
  if (estimatedDuration === "invalid") {
    return { ok: false, error: "Estimated duration must be a whole number" };
  }

  const requestedIngestStatus = trimNullable(body.ingestStatus);
  if (body.ingestStatus !== undefined && !requestedIngestStatus) {
    return { ok: false, error: "Invalid ingest status" };
  }
  if (
    requestedIngestStatus &&
    !SHOT_INGEST_STATUS_SET.has(requestedIngestStatus)
  ) {
    return { ok: false, error: "Invalid ingest status" };
  }

  const missingMediaRequested = Boolean(body.missingMedia);
  const ingestStatus = (requestedIngestStatus ??
    (missingMediaRequested
      ? "MISSING_MEDIA"
      : fileCount && fileCount > 0
        ? "RECEIVED"
        : "NOT_RECEIVED")) as ShotIngestStatus;

  return {
    ok: true,
    data: {
      shotNumber,
      size: trimNullable(body.size),
      movement: trimNullable(body.movement),
      angle: trimNullable(body.angle),
      lens: trimNullable(body.lens),
      frameRate: trimNullable(body.frameRate),
      equipment: trimNullable(body.equipment),
      lighting: trimNullable(body.lighting),
      description,
      imageUrl: trimNullable(body.imageUrl),
      notes: trimNullable(body.notes),
      estimatedDuration,
      locationId: validatedLocationId,
      blockingNotes: trimNullable(body.blockingNotes),
      cameraPlacement: trimNullable(body.cameraPlacement),
      lightingPlotNotes: trimNullable(body.lightingPlotNotes),
      ingestStatus,
      sourceLabel: trimNullable(body.sourceLabel),
      fileCount,
      missingMedia: Boolean(
        missingMediaRequested || ingestStatus === "MISSING_MEDIA",
      ),
      ingestNotes: trimNullable(body.ingestNotes),
      completed: body.completed !== undefined ? Boolean(body.completed) : false,
    },
  };
}
