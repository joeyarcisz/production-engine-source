import { SHOOT_DAY_CAPTURE_PACK_VERSION } from "@/lib/shoot-day-capture";
import type { ShotIngestStatus } from "@/lib/production-types";

export interface ShotListImportRow {
  shotNumber?: string;
  description?: string;
  size?: string;
  movement?: string;
  angle?: string;
  lens?: string;
  frameRate?: string;
  equipment?: string;
  lighting?: string;
  notes?: string;
  completed?: boolean;
  ingestStatus?: ShotIngestStatus;
  sourceLabel?: string;
  fileCount?: number;
  missingMedia?: boolean;
  ingestNotes?: string;
}

export type ShotListImportFormat =
  | "empty"
  | "csv"
  | "checklist-json"
  | "shot-json"
  | "capture-pack-json";

export interface ShotListImportResult {
  format: ShotListImportFormat;
  rows: ShotListImportRow[];
}

interface ChecklistSection {
  id?: string;
  lane?: string;
  title: string;
  target?: string;
  tags: string[];
  status?: string;
  variants: ChecklistVariant[];
}

interface ChecklistVariant {
  id?: string;
  label: string;
  status?: string;
}

const CSV_COLUMN_MAP: Record<string, keyof ShotListImportRow> = {
  shot: "shotNumber",
  "shot number": "shotNumber",
  "#": "shotNumber",
  description: "description",
  desc: "description",
  size: "size",
  "shot size": "size",
  movement: "movement",
  "camera movement": "movement",
  angle: "angle",
  "camera angle": "angle",
  lens: "lens",
  "frame rate": "frameRate",
  fps: "frameRate",
  equipment: "equipment",
  gear: "equipment",
  lighting: "lighting",
  notes: "notes",
  "field note": "notes",
  "ingest status": "ingestStatus",
  ingest_status: "ingestStatus",
  "source/card": "sourceLabel",
  "source label": "sourceLabel",
  source_label: "sourceLabel",
  "file count": "fileCount",
  file_count: "fileCount",
  files: "fileCount",
  "missing media": "missingMedia",
  missing_media: "missingMedia",
  "ingest notes": "ingestNotes",
  ingest_notes: "ingestNotes",
  status: "completed",
  completed: "completed",
};

const KNOWN_COLUMNS = new Set(Object.keys(CSV_COLUMN_MAP));

function parseDelimitedLine(line: string, delimiter: "," | "\t"): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseCompleted(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (["captured", "complete", "completed", "done", "true", "yes", "y", "1"].includes(normalized)) {
    return true;
  }
  if (["open", "incomplete", "false", "no", "n", "0"].includes(normalized)) {
    return false;
  }
  return undefined;
}

function parseMissingMedia(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (["missing", "missing_media", "true", "yes", "y", "1"].includes(normalized)) return true;
  if (["received", "false", "no", "n", "0"].includes(normalized)) return false;
  return undefined;
}

function parseFileCount(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const count = Number(value);
  return Number.isInteger(count) && count >= 0 ? count : undefined;
}

function parseIngestStatus(value: unknown): ShotIngestStatus | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (
    normalized === "NOT_RECEIVED" ||
    normalized === "RECEIVED" ||
    normalized === "INGESTED" ||
    normalized === "TAGGED" ||
    normalized === "IN_POST" ||
    normalized === "DELIVERED" ||
    normalized === "MISSING_MEDIA"
  ) {
    return normalized;
  }
  return undefined;
}

export function parseShotListCsv(raw: string): ShotListImportRow[] {
  const lines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes("\t") ? "\t" : ",";
  const firstFields = parseDelimitedLine(lines[0], delimiter).map((field) =>
    field.toLowerCase(),
  );
  const hasHeader = firstFields.some((field) => KNOWN_COLUMNS.has(field));

  let headers: (keyof ShotListImportRow | null)[];
  let dataLines: string[];

  if (hasHeader) {
    headers = firstFields.map((field) => CSV_COLUMN_MAP[field] ?? null);
    dataLines = lines.slice(1);
  } else {
    headers = ["shotNumber", "description"];
    dataLines = lines;
  }

  const rows: ShotListImportRow[] = [];
  for (const line of dataLines) {
    if (!line.trim()) continue;
    const fields = parseDelimitedLine(line, delimiter);
    const row: ShotListImportRow = {};
    headers.forEach((key, i) => {
      if (!key || fields[i] === undefined || fields[i] === "") return;
      if (key === "completed") {
        const completed = parseCompleted(fields[i]);
        if (completed !== undefined) row.completed = completed;
        return;
      }
      if (key === "missingMedia") {
        const missingMedia = parseMissingMedia(fields[i]);
        if (missingMedia !== undefined) row.missingMedia = missingMedia;
        return;
      }
      if (key === "fileCount") {
        const fileCount = parseFileCount(fields[i]);
        if (fileCount !== undefined) row.fileCount = fileCount;
        return;
      }
      if (key === "ingestStatus") {
        const ingestStatus = parseIngestStatus(fields[i]);
        if (ingestStatus) row.ingestStatus = ingestStatus;
        return;
      }
      row[key] = fields[i];
    });
    if (!row.description && !row.shotNumber) continue;
    rows.push(row);
  }

  return rows;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const text = stringValue(item);
    return text ? [text] : [];
  });
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function checklistSourceArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const object = objectValue(value);
  if (!object) return [];

  for (const key of ["checks", "sections", "items", "shotItems", "shots"]) {
    const candidate = object[key];
    if (Array.isArray(candidate)) return candidate;
  }

  return [];
}

function directShotSourceArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const object = objectValue(value);
  if (!object) return [];
  return Array.isArray(object.shots) ? object.shots : [];
}

function parseDirectShotRow(value: unknown): ShotListImportRow | null {
  const object = objectValue(value);
  if (!object || Array.isArray(object.variants)) return null;

  const shotNumber = stringValue(object.shotNumber) ?? stringValue(object.shot_number);
  const description = stringValue(object.description) ?? stringValue(object.title);
  const hasShotFields = [
    shotNumber,
    object.status,
    object.completed,
    object.size,
    object.movement,
    object.angle,
    object.lens,
    object.frameRate,
    object.frame_rate,
    object.equipment,
    object.lighting,
    object.ingestStatus,
    object.ingest_status,
  ].some((field) => field !== undefined && field !== null && field !== "");

  if (!description || !hasShotFields) return null;

  const completed =
    parseCompleted(object.completed) ??
    parseCompleted(object.status) ??
    parseCompleted(object.shot_status);
  const row: ShotListImportRow = {
    description,
  };
  const size = stringValue(object.size);
  const movement = stringValue(object.movement);
  const angle = stringValue(object.angle);
  const lens = stringValue(object.lens);
  const frameRate = stringValue(object.frameRate) ?? stringValue(object.frame_rate);
  const equipment = stringValue(object.equipment);
  const lighting = stringValue(object.lighting);
  const notes = stringValue(object.notes);
  const ingestStatus =
    parseIngestStatus(object.ingestStatus) ?? parseIngestStatus(object.ingest_status);
  const sourceLabel =
    stringValue(object.sourceLabel) ??
    stringValue(object.source_label) ??
    stringValue(object.source_card);
  const fileCount = parseFileCount(object.fileCount) ?? parseFileCount(object.file_count);
  const missingMedia =
    parseMissingMedia(object.missingMedia) ?? parseMissingMedia(object.missing_media);
  const ingestNotes =
    stringValue(object.ingestNotes) ?? stringValue(object.ingest_notes);

  if (shotNumber) row.shotNumber = shotNumber;
  if (size) row.size = size;
  if (movement) row.movement = movement;
  if (angle) row.angle = angle;
  if (lens) row.lens = lens;
  if (frameRate) row.frameRate = frameRate;
  if (equipment) row.equipment = equipment;
  if (lighting) row.lighting = lighting;
  if (notes) row.notes = notes;
  if (completed !== undefined) row.completed = completed;
  if (ingestStatus) row.ingestStatus = ingestStatus;
  if (sourceLabel) row.sourceLabel = sourceLabel;
  if (fileCount !== undefined) row.fileCount = fileCount;
  if (missingMedia !== undefined) row.missingMedia = missingMedia;
  if (ingestNotes) row.ingestNotes = ingestNotes;
  return row;
}

export function parseShotRowsJson(value: unknown): ShotListImportRow[] {
  return directShotSourceArray(value).flatMap((item) => {
    const row = parseDirectShotRow(item);
    return row ? [row] : [];
  });
}

export function parseCapturePackJson(value: unknown): ShotListImportRow[] {
  const object = objectValue(value);
  if (object?.version !== SHOOT_DAY_CAPTURE_PACK_VERSION) return [];
  return parseShotRowsJson(object);
}

function parseChecklistVariant(value: unknown): ChecklistVariant | null {
  if (typeof value === "string") return { label: value.trim() };
  const object = objectValue(value);
  if (!object) return null;

  const label =
    stringValue(object.label) ??
    stringValue(object.title) ??
    stringValue(object.name) ??
    stringValue(object.description);
  if (!label) return null;

  return {
    id: stringValue(object.id),
    label,
    status: stringValue(object.status),
  };
}

function parseChecklistSection(value: unknown): ChecklistSection | null {
  const object = objectValue(value);
  if (!object) return null;

  const title =
    stringValue(object.title) ??
    stringValue(object.name) ??
    stringValue(object.label) ??
    stringValue(object.description);
  if (!title) return null;

  const variants = Array.isArray(object.variants)
    ? object.variants.flatMap((variant) => {
        const parsed = parseChecklistVariant(variant);
        return parsed ? [parsed] : [];
      })
    : [];

  return {
    id: stringValue(object.id),
    lane: stringValue(object.lane),
    title,
    target: stringValue(object.target),
    tags: stringArray(object.tags),
    status: stringValue(object.status),
    variants:
      variants.length > 0
        ? variants
        : [
            {
              id: stringValue(object.id),
              label: stringValue(object.description) ?? title,
              status: stringValue(object.status),
            },
          ],
  };
}

function alphaSuffix(index: number): string {
  let value = index + 1;
  let suffix = "";
  while (value > 0) {
    value -= 1;
    suffix = String.fromCharCode(65 + (value % 26)) + suffix;
    value = Math.floor(value / 26);
  }
  return suffix;
}

function compactNotes(section: ChecklistSection, variant: ChecklistVariant): string {
  const lines = [
    `Checklist item: ${section.title}`,
    section.target ? `Target: ${section.target}` : null,
    section.lane ? `Lane: ${section.lane}` : null,
    section.tags.length > 0 ? `Tags: ${section.tags.join(", ")}` : null,
    section.id || variant.id
      ? `Source IDs: ${[section.id, variant.id].filter(Boolean).join(" / ")}`
      : null,
  ];
  return lines.filter(Boolean).join("\n");
}

export function parseChecklistJson(value: unknown): ShotListImportRow[] {
  return checklistSourceArray(value)
    .flatMap((sectionValue, sectionIndex) => {
      const section = parseChecklistSection(sectionValue);
      if (!section) return [];

      return section.variants.map((variant, variantIndex) => {
        const hasMultipleVariants = section.variants.length > 1;
        const variantCompleted = parseCompleted(variant.status);
        const sectionCompleted = parseCompleted(section.status);
        return {
          shotNumber: `${sectionIndex + 1}${hasMultipleVariants ? alphaSuffix(variantIndex) : ""}`,
          description: `${section.title} - ${variant.label}`,
          notes: compactNotes(section, variant),
          completed: variantCompleted ?? sectionCompleted ?? false,
        };
      });
    })
    .filter((row) => row.description.trim().length > 0);
}

export function parseShotListImportText(raw: string): ShotListImportResult {
  const trimmed = raw.trim();
  if (!trimmed) return { format: "empty", rows: [] };

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      const capturePackRows = parseCapturePackJson(parsed);
      if (capturePackRows.length > 0) {
        return { format: "capture-pack-json", rows: capturePackRows };
      }

      const shotRows = parseShotRowsJson(parsed);
      if (shotRows.length > 0) {
        return { format: "shot-json", rows: shotRows };
      }

      return { format: "checklist-json", rows: parseChecklistJson(parsed) };
    } catch {
      return { format: "checklist-json", rows: [] };
    }
  }

  return { format: "csv", rows: parseShotListCsv(raw) };
}
