import type { ShotListImportRow } from "@/lib/shot-list-import";

export interface ShotListTransferMetadata {
  transferId?: string;
  sourceLabel?: string;
  selectedSourceRoot?: string;
  selectedSourceFileCount?: number;
  destinationLabel?: string;
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function basename(value: string | undefined) {
  if (!value) return undefined;
  const normalized = value.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized.split("/").filter(Boolean).pop();
}

function positiveInteger(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

function clean(value: string | undefined) {
  return value?.trim() || "";
}

export function buildShotListTransferNotes(metadata: ShotListTransferMetadata) {
  const transferId = clean(metadata.transferId);
  const sourceLabel = clean(metadata.sourceLabel);
  const selectedSourceRoot = clean(metadata.selectedSourceRoot);
  const destinationLabel = clean(metadata.destinationLabel);
  const selectedSourceFileCount = metadata.selectedSourceFileCount ?? 0;

  return [
    transferId ? `Transfer manifest: ${transferId}` : null,
    sourceLabel ? `Transfer source: ${sourceLabel}` : null,
    selectedSourceRoot ? `Selected folder: ${selectedSourceRoot}` : null,
    selectedSourceFileCount > 0 ? `Source files selected: ${selectedSourceFileCount}` : null,
    destinationLabel ? `Destination: ${destinationLabel}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function applyShotListTransferMetadata(
  rows: ShotListImportRow[],
  metadata: ShotListTransferMetadata,
) {
  const sourceLabel = clean(metadata.sourceLabel);
  const transferNotes = buildShotListTransferNotes(metadata);
  const selectedSourceFileCount = metadata.selectedSourceFileCount ?? 0;
  const hasSelectedSourceFiles = selectedSourceFileCount > 0;

  if (!sourceLabel && !transferNotes && !hasSelectedSourceFiles) return rows;

  return rows.map((row) => ({
    ...row,
    sourceLabel: row.sourceLabel ?? (sourceLabel || undefined),
    fileCount: row.fileCount ?? (hasSelectedSourceFiles ? selectedSourceFileCount : undefined),
    ingestStatus: row.ingestStatus ?? (hasSelectedSourceFiles ? "RECEIVED" : undefined),
    ingestNotes: [row.ingestNotes, transferNotes].filter(Boolean).join("\n") || undefined,
  }));
}

export function transferMetadataFromManifest(value: unknown): ShotListTransferMetadata | null {
  const object = objectValue(value);
  if (!object || object.version !== 1) return null;
  const summary = objectValue(object.summary);
  const transferId = stringValue(object.transferId);
  const files = positiveInteger(summary?.files);
  const sourceRoot = stringValue(object.sourceRoot);
  const destinationRoot = stringValue(object.destinationRoot);
  const sourceLabel = stringValue(object.sourceLabel) ?? basename(sourceRoot);
  const destinationLabel = stringValue(object.destinationLabel) ?? destinationRoot;

  if (!transferId && !sourceLabel && !destinationLabel && !files) return null;

  return {
    transferId,
    sourceLabel,
    selectedSourceRoot: basename(sourceRoot),
    selectedSourceFileCount: files,
    destinationLabel,
  };
}

export function transferMetadataFromManifestText(raw: string): ShotListTransferMetadata | null {
  try {
    return transferMetadataFromManifest(JSON.parse(raw));
  } catch {
    return null;
  }
}
