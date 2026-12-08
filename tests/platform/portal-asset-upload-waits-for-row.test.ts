/**
 * After a stage upload on the producer Portal tab (ProjectDetailClient.tsx,
 * handleAdminUpload) or the client portal (PortalProjectClient.tsx,
 * handleFileUpload), the PortalAsset row for the file is written later by
 * the Blob onUploadCompleted webhook, not by the upload request itself. The
 * old code waited a fixed 1.5 s and reloaded once, so a stage could read
 * "Delivery 0 files" long after a clean upload while the assets endpoint
 * already had the row (seen live 2026-09-28, 20+ s after upload). The fix
 * polls the asset list until the new rows land, or gives up and tells the
 * user to refresh.
 *
 * These tests exercise the shared helper, lib/portal-asset-upload-wait.ts,
 * against a controlled clock, and pin both components to call it instead of
 * the old fixed wait.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import {
  ASSET_WAIT_ATTEMPTS,
  ASSET_WAIT_INTERVAL_MS,
  ASSET_WAIT_PENDING_MANY,
  ASSET_WAIT_PENDING_ONE,
  assetWaitPendingMessage,
  type StageAssetMap,
  waitForStageAssets,
} from "../../lib/portal-asset-upload-wait";

type Row = { id: string };

function makeClock() {
  let now = 0;
  const sleep = async (ms: number) => {
    now += ms;
  };
  return { sleep, clockNow: () => now };
}

describe("waitForStageAssets", () => {
  test("the list refreshes once the webhook row lands after 1.5 s", async () => {
    const { sleep, clockNow } = makeClock();
    const calls: number[] = [];
    // The webhook writes the row 4 s after the upload finishes.
    const serverRowsAt = (ms: number): StageAssetMap<Row> =>
      ms >= 4000 ? { delivery: [{ id: "row-1" }] } : { delivery: [] };
    const fetchAssets = async (): Promise<StageAssetMap<Row>> => {
      calls.push(clockNow());
      return serverRowsAt(clockNow());
    };

    // The old code read the list once, at 1500 ms, and saw no row.
    assert.equal(serverRowsAt(1500).delivery.length, 0);

    const result = await waitForStageAssets<Row>({
      fetchAssets,
      stage: "delivery",
      baselineCount: 0,
      added: 1,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.delivery.length, 1);
    assert.deepEqual(calls, [2000, 4000]);
  });

  test("two files wait for both rows", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchAssets = async (): Promise<StageAssetMap<Row>> => {
      const t = clockNow();
      if (t >= 6000) return { delivery: [{ id: "row-1" }, { id: "row-2" }] };
      if (t >= 2000) return { delivery: [{ id: "row-1" }] };
      return { delivery: [] };
    };

    const result = await waitForStageAssets<Row>({
      fetchAssets,
      stage: "delivery",
      baselineCount: 0,
      added: 2,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.delivery.length, 2);
    assert.equal(clockNow(), 6000);
  });

  test("a failed check keeps polling", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchAssets = async (): Promise<StageAssetMap<Row> | null> => {
      const t = clockNow();
      if (t === 2000) throw new Error("network hiccup");
      if (t === 4000) return null;
      return { delivery: [{ id: "row-1" }] };
    };

    const result = await waitForStageAssets<Row>({
      fetchAssets,
      stage: "delivery",
      baselineCount: 0,
      added: 1,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.delivery.length, 1);
  });

  test("a row that never appears gives up and says so", async () => {
    const { sleep } = makeClock();
    let calls = 0;
    const fetchAssets = async (): Promise<StageAssetMap<Row>> => {
      calls += 1;
      return { delivery: [] };
    };

    const result = await waitForStageAssets<Row>({
      fetchAssets,
      stage: "delivery",
      baselineCount: 0,
      added: 1,
      sleep,
    });

    assert.equal(result, null);
    assert.equal(calls, ASSET_WAIT_ATTEMPTS);
    assert.equal(ASSET_WAIT_ATTEMPTS * ASSET_WAIT_INTERVAL_MS, 30000);

    assert.equal(assetWaitPendingMessage(1), ASSET_WAIT_PENDING_ONE);
    assert.equal(assetWaitPendingMessage(2), ASSET_WAIT_PENDING_MANY);
    const emDash = String.fromCharCode(8212);
    assert.ok(!ASSET_WAIT_PENDING_ONE.includes(emDash));
    assert.ok(!ASSET_WAIT_PENDING_MANY.includes(emDash));
  });

  test("rows on another stage do not count", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchAssets = async (): Promise<StageAssetMap<Row>> => {
      if (clockNow() >= 2000) {
        return { preProduction: [{ id: "row-1" }], delivery: [] };
      }
      return { delivery: [] };
    };

    const result = await waitForStageAssets<Row>({
      fetchAssets,
      stage: "delivery",
      baselineCount: 0,
      added: 1,
      sleep,
      attempts: 3,
    });

    assert.equal(result, null);
  });
});

describe("component source pins", () => {
  function sliceBetween(source: string, startMarker: string, endMarker: string): string {
    const start = source.indexOf(startMarker);
    assert.ok(start >= 0, `expected to find ${JSON.stringify(startMarker)}`);
    const end = source.indexOf(endMarker, start);
    assert.ok(end >= 0, `expected to find ${JSON.stringify(endMarker)} after the start marker`);
    return source.slice(start, end);
  }

  test("ProjectDetailClient.handleAdminUpload polls instead of a fixed 1.5 s wait", () => {
    const FILE = "app/app/production/projects/[id]/ProjectDetailClient.tsx";
    const source = readFileSync(join(process.cwd(), FILE), "utf8");
    const fn = sliceBetween(
      source,
      "async function handleAdminUpload(",
      "async function deleteAsset(",
    );

    assert.ok(fn.includes("waitForStageAssets("), "should call waitForStageAssets(");
    assert.ok(
      fn.includes("/api/admin/portal/${projectId}/assets`"),
      "should list assets via /api/admin/portal/<id>/assets",
    );
    assert.ok(
      fn.includes("setAssetUploadPending(assetWaitPendingMessage("),
      "should set the pending message via assetWaitPendingMessage",
    );
    assert.ok(
      !/setTimeout\(r,\s*1500\)/.test(fn),
      "should not still use the old fixed 1.5 s wait",
    );
    assert.match(
      source,
      /\{assetUploadPending &&/,
      "should render assetUploadPending somewhere in the file",
    );
  });

  test("PortalProjectClient.handleFileUpload polls instead of a fixed 1.5 s wait", () => {
    const FILE = "app/portal/[projectId]/PortalProjectClient.tsx";
    const source = readFileSync(join(process.cwd(), FILE), "utf8");
    const fn = sliceBetween(
      source,
      "async function handleFileUpload(",
      "async function deleteAsset(",
    );

    assert.ok(fn.includes("waitForStageAssets("), "should call waitForStageAssets(");
    assert.ok(
      fn.includes("/api/portal/projects/${projectId}/assets`"),
      "should list assets via /api/portal/projects/<id>/assets",
    );
    assert.ok(
      fn.includes("setAssetUploadPending(assetWaitPendingMessage("),
      "should set the pending message via assetWaitPendingMessage",
    );
    assert.ok(
      !/setTimeout\(r,\s*1500\)/.test(fn),
      "should not still use the old fixed 1.5 s wait",
    );
    assert.match(
      source,
      /\{assetUploadPending &&/,
      "should render assetUploadPending somewhere in the file",
    );
  });
});
