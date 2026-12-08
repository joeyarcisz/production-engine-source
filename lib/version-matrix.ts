import type { DeliveryLane, VersionStatus } from "@prisma/client";

/**
 * The single label map for VersionStatus. Every place that shows a version
 * status to a producer (VersionStatusChip, the matrix count strip, the advance
 * button, and the release-readiness facts on the packages/receipts/legal
 * supers/language version detail pages) reuses this instead of rendering the
 * raw wip/review/finishsafe/releasesafe/delivered code.
 */
export const VERSION_STATUS_LABELS: Record<VersionStatus, string> = {
  wip: "In progress",
  review: "In review",
  finishsafe: "QC passed",
  releasesafe: "Cleared to deliver",
  delivered: "Delivered",
};

/**
 * The single label map for DeliveryLane ("Platform" on screen). Reused by
 * DeliveryLaneBadge and VersionVariantForm's platform dropdown so the three
 * copies that used to exist can't drift again.
 */
export const LANE_LABELS: Record<DeliveryLane, string> = {
  broadcast: "Broadcast",
  paid_social: "Social ad",
  organic_social: "Social post",
  web: "Web",
  ctv: "Streaming TV",
  ecommerce: "Ecommerce",
  in_store: "In-store",
  internal: "Internal",
  creator_handoff: "Sent to creator",
  other: "Other",
};

/** The version fields the matrix groups on. Callers pass richer rows through. */
export interface VersionMatrixInput {
  runtimeSeconds: number;
  aspectRatio: string;
  language: string;
  deliveryLane: DeliveryLane;
  versionTag: string;
}

export interface VersionMatrixRow<T> {
  key: string;
  runtime: number;
  ratio: string;
  language: string;
  /** Every version in this (tuple, lane) cell, in versionTag order. */
  cells: Record<string, T[]>;
}

export interface VersionMatrix<T> {
  lanes: DeliveryLane[];
  rows: VersionMatrixRow<T>[];
}

export function tupleKey(
  runtime: number,
  ratio: string,
  language: string,
): string {
  return `${runtime}__${ratio}__${language}`;
}

/**
 * Group version variants into matrix rows (runtime, ratio, language) by lane.
 *
 * Every cell holds an ARRAY, never a single version. VersionVariant carries no
 * uniqueness constraint on that tuple, and a promoted brief deliberately seeds
 * N rows per matrix row that differ only in versionTag. Keying a cell to one
 * version made every promoted project drop all but the first of those, while
 * the summary strip below the table kept counting the raw rows: the table
 * said four cuts and the strip said seven.
 */
export function buildVersionMatrix<T extends VersionMatrixInput>(
  versions: T[],
): VersionMatrix<T> {
  const rowMap = new Map<string, VersionMatrixRow<T>>();
  const lanes = new Set<DeliveryLane>();

  for (const v of versions) {
    const key = tupleKey(v.runtimeSeconds, v.aspectRatio, v.language);
    let row = rowMap.get(key);
    if (!row) {
      row = {
        key,
        runtime: v.runtimeSeconds,
        ratio: v.aspectRatio,
        language: v.language,
        cells: {},
      };
      rowMap.set(key, row);
    }
    (row.cells[v.deliveryLane] ??= []).push(v);
    lanes.add(v.deliveryLane);
  }

  const rows = Array.from(rowMap.values()).sort((a, b) => {
    if (a.runtime !== b.runtime) return a.runtime - b.runtime;
    if (a.ratio !== b.ratio) return a.ratio.localeCompare(b.ratio);
    return a.language.localeCompare(b.language);
  });

  for (const row of rows) {
    for (const lane of Object.keys(row.cells)) {
      row.cells[lane].sort((a, b) => a.versionTag.localeCompare(b.versionTag));
    }
  }

  const sortedLanes = Array.from(lanes).sort((a, b) =>
    LANE_LABELS[a].localeCompare(LANE_LABELS[b]),
  );

  return { lanes: sortedLanes, rows };
}
