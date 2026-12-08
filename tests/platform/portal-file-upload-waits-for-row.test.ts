/**
 * The client-portal file upload (PortalProjectClient.tsx,
 * handleFileUploadSubmit) waited a fixed 1.5 s and reloaded once, but the
 * ProjectFile row is written later by the Blob onUploadCompleted webhook, so
 * a clean upload could still read the old file list. This mirrors the
 * sibling fix for stage assets: poll the file list until the new rows land,
 * or give up and tell the user to refresh.
 *
 * These tests exercise the shared helper, lib/portal-asset-upload-wait.ts,
 * against a controlled clock, and pin the component to call it instead of
 * the old fixed wait.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { ASSET_WAIT_ATTEMPTS, waitForRows } from "../../lib/portal-asset-upload-wait";

type Row = { id: string };

function makeClock() {
  let now = 0;
  const sleep = async (ms: number) => {
    now += ms;
  };
  return { sleep, clockNow: () => now };
}

describe("waitForRows", () => {
  test("rows land on the second check", async () => {
    const { sleep, clockNow } = makeClock();
    const calls: number[] = [];
    // The webhook writes the row 4 s after the upload finishes.
    const rowsAt = (ms: number): Row[] => (ms >= 4000 ? [{ id: "row-1" }] : []);
    const fetchRows = async (): Promise<Row[]> => {
      calls.push(clockNow());
      return rowsAt(clockNow());
    };

    const result = await waitForRows<Row[]>({
      fetchRows,
      countRows: (rows) => rows.length,
      target: 1,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.length, 1);
    assert.deepEqual(calls, [2000, 4000]);
    assert.equal(clockNow(), 4000);
  });

  test("two files wait until the count reaches baseline plus two", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchRows = async (): Promise<Row[]> => {
      const t = clockNow();
      if (t >= 6000) return [{ id: "b-1" }, { id: "row-1" }, { id: "row-2" }];
      if (t >= 2000) return [{ id: "b-1" }, { id: "row-1" }];
      return [{ id: "b-1" }];
    };

    const result = await waitForRows<Row[]>({
      fetchRows,
      countRows: (rows) => rows.length,
      target: 3,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.length, 3);
    assert.equal(clockNow(), 6000);
  });

  test("a thrown fetch keeps polling", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchRows = async (): Promise<Row[]> => {
      const t = clockNow();
      if (t === 2000) throw new Error("network hiccup");
      if (t === 4000) return [];
      return [{ id: "row-1" }];
    };

    const result = await waitForRows<Row[]>({
      fetchRows,
      countRows: (rows) => rows.length,
      target: 1,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.length, 1);
  });

  test("a row that never lands gives up after exactly 15 checks", async () => {
    const { sleep } = makeClock();
    let calls = 0;
    const fetchRows = async (): Promise<Row[]> => {
      calls += 1;
      return [];
    };

    const result = await waitForRows<Row[]>({
      fetchRows,
      countRows: (rows) => rows.length,
      target: 1,
      sleep,
    });

    assert.equal(result, null);
    assert.equal(calls, 15);
    assert.equal(calls, ASSET_WAIT_ATTEMPTS);
  });

  test("a non-null result below target keeps polling", async () => {
    const { sleep, clockNow } = makeClock();
    const fetchRows = async (): Promise<Row[]> => {
      const t = clockNow();
      if (t >= 4000) return [{ id: "row-1" }, { id: "row-2" }];
      return [{ id: "row-1" }];
    };

    const result = await waitForRows<Row[]>({
      fetchRows,
      countRows: (rows) => rows.length,
      target: 2,
      sleep,
    });

    assert.ok(result != null);
    assert.equal(result!.length, 2);
    assert.equal(clockNow(), 4000);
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

  test("PortalProjectClient.handleFileUploadSubmit polls instead of a fixed 1.5 s wait", () => {
    const FILE = "app/portal/[projectId]/PortalProjectClient.tsx";
    const source = readFileSync(join(process.cwd(), FILE), "utf8");
    const fn = sliceBetween(
      source,
      "async function handleFileUploadSubmit(",
      "async function handleDeleteFile(",
    );

    assert.ok(fn.includes("waitForRows("), "should call waitForRows(");
    assert.ok(
      fn.includes("/api/portal/projects/${projectId}/files`"),
      "should list files via /api/portal/projects/<id>/files",
    );
    assert.ok(
      fn.includes("setFileUploadPending(assetWaitPendingMessage("),
      "should set the pending message via assetWaitPendingMessage",
    );
    assert.ok(
      fn.includes("failure-honesty: silent because"),
      "should carry the failure-honesty marker on the baseline catch",
    );
    assert.ok(
      !/setTimeout\(r,\s*1500\)/.test(fn),
      "should not still use the old fixed 1.5 s wait",
    );
    assert.match(
      source,
      /\{fileUploadPending &&/,
      "should render fileUploadPending somewhere in the file",
    );
  });
});
