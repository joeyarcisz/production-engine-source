import type { VersionStatus } from "@prisma/client";

/**
 * KB naming architecture (line 1164):
 * [project]_[master or variant]_[length]_[ratio]_[lang]_[legal]_[version]_[status]
 *
 * Example: brand_launch_masterA_30_16x9_en_standard_v03_finishsafe
 *
 * Master vs variant: the KB calls the primary master "masterA" to leave room
 * for a future "masterB" in versioning. This lib preserves that convention.
 */
export interface NameInputs {
  projectSlug: string;
  isMaster: boolean;
  runtimeSeconds: number;
  aspectRatio: string;
  language: string;
  legalState: string;
  versionTag: string;
  status: VersionStatus;
}

/**
 * Compose an 8-part KB-compliant file name from structured inputs.
 * String inputs are slugified (lowercase, non-alphanumeric -> underscore).
 * Status is passed through unchanged (already a safe enum value).
 */
export function composeVersionFileName(input: NameInputs): string {
  const master = input.isMaster ? "masterA" : "variant";
  const parts = [
    slugify(input.projectSlug),
    master,
    `${input.runtimeSeconds}`,
    slugify(input.aspectRatio),
    slugify(input.language),
    slugify(input.legalState),
    slugify(input.versionTag),
    input.status,
  ];
  return parts.join("_");
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Inverse of composeVersionFileName. Best-effort parse of a structured name
 * into its 8 parts. Returns null if fewer than 8 parts are present.
 *
 * The project slug itself may contain underscores from the original slugify
 * step, so we consume the LAST 7 segments as the structured fields and
 * treat everything before them as the project slug.
 *
 * Round-trip caveat: fields other than projectSlug (legalState, aspectRatio,
 * language, versionTag) must slugify to a single underscore-free segment for
 * parsing to recover the original value. Multi-word slugified fields produce
 * ambiguity that cannot be resolved from the name alone.
 */
export function parseVersionFileName(
  name: string,
): Partial<NameInputs> | null {
  const parts = name.split("_");
  if (parts.length < 8) return null;

  const statusIdx = parts.length - 1;
  const versionIdx = parts.length - 2;
  const legalIdx = parts.length - 3;
  const languageIdx = parts.length - 4;
  const ratioIdx = parts.length - 5;
  const lengthIdx = parts.length - 6;
  const masterIdx = parts.length - 7;
  const projectSlug = parts.slice(0, masterIdx).join("_");

  const status = parts[statusIdx] as VersionStatus;
  const versionTag = parts[versionIdx];
  const legalState = parts[legalIdx];
  const language = parts[languageIdx];
  const aspectRatio = parts[ratioIdx];
  const length = parts[lengthIdx];
  const masterFlag = parts[masterIdx];

  const runtimeSeconds = Number.parseInt(length, 10);
  if (Number.isNaN(runtimeSeconds)) return null;

  const isMaster = masterFlag === "masterA";

  return {
    projectSlug,
    isMaster,
    runtimeSeconds,
    aspectRatio,
    language,
    legalState,
    versionTag,
    status,
  };
}
