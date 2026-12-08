// The PortalAsset row for a stage upload is written by the Blob
// onUploadCompleted webhook, not by the upload request itself, and that
// webhook regularly lands after the old fixed 1.5 s wait. Instead of
// guessing a delay, poll the asset list until the new rows show up (or give
// up and tell the user to refresh). This mirrors
// TeamReviewClient.handleUploadSubmit. The same shape covers the client
// portal's project files (ProjectFile rows), whose upload also finishes
// before the row is written.

export type StageAssetMap<T> = Record<string, T[]>;

export const ASSET_WAIT_ATTEMPTS = 15;
export const ASSET_WAIT_INTERVAL_MS = 2000;

export const ASSET_WAIT_PENDING_ONE =
  "The file uploaded but is taking a while to appear. Refresh in a minute.";
export const ASSET_WAIT_PENDING_MANY =
  "The files uploaded but are taking a while to appear. Refresh in a minute.";

export function stageAssetCount<T>(
  assets: StageAssetMap<T> | null | undefined,
  stage: string,
): number {
  return assets?.[stage]?.length ?? 0;
}

export function assetWaitPendingMessage(fileCount: number): string {
  return fileCount === 1 ? ASSET_WAIT_PENDING_ONE : ASSET_WAIT_PENDING_MANY;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForRows<T>(options: {
  fetchRows: () => Promise<T | null>;
  countRows: (rows: T) => number;
  target: number;
  attempts?: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<T | null> {
  const {
    fetchRows,
    countRows,
    target,
    attempts = ASSET_WAIT_ATTEMPTS,
    intervalMs = ASSET_WAIT_INTERVAL_MS,
    sleep = defaultSleep,
  } = options;

  for (let i = 0; i < attempts; i += 1) {
    await sleep(intervalMs);
    let result: T | null = null;
    try {
      result = await fetchRows();
    } catch {
      result = null;
    }
    if (result != null && countRows(result) >= target) {
      return result;
    }
  }
  return null;
}

export async function waitForStageAssets<T>(options: {
  fetchAssets: () => Promise<StageAssetMap<T> | null>;
  stage: string;
  baselineCount: number;
  added: number;
  attempts?: number;
  intervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<StageAssetMap<T> | null> {
  const { fetchAssets, stage, baselineCount, added, attempts, intervalMs, sleep } = options;

  return waitForRows({
    fetchRows: fetchAssets,
    countRows: (rows) => stageAssetCount(rows, stage),
    target: baselineCount + added,
    attempts,
    intervalMs,
    sleep,
  });
}
