import assert from "node:assert/strict";
import test from "node:test";
import { readSpreadsheet } from "../../lib/integrations/assistant-tools";
import { readSheetGrid } from "../../lib/google-sheets-import";
import { exportGoogleSheet, GoogleSheetsError, GOOGLE_SHEET_MIME } from "../../lib/google-sheets";

const FILE_ID = "synthetic_sheet_12345";

test("every import read requires Google's per-file app authorization even with a legacy token", async () => {
  const previousFetch = globalThis.fetch;
  try {
    for (const authorization of [false, undefined, "true", 1, null]) {
      for (const read of [
        () => readSheetGrid("synthetic-legacy-broad-token", FILE_ID, null),
        () => exportGoogleSheet("synthetic-legacy-broad-token", FILE_ID),
        () => readSpreadsheet(FILE_ID, "synthetic-legacy-broad-token"),
      ]) {
        const urls: string[] = [];
        globalThis.fetch = (async (url) => {
          urls.push(String(url));
          return Response.json({ name: "Synthetic sheet", mimeType: GOOGLE_SHEET_MIME, isAppAuthorized: authorization });
        }) as typeof fetch;
        await assert.rejects(read, (error: unknown) => error instanceof GoogleSheetsError && error.status === 403);
        assert.equal(urls.length, 1, "no cell read or content download may precede authorization");
        assert.match(urls[0], /www.googleapis.com\/drive\/v3\/files\//);
        assert.match(urls[0], /isAppAuthorized/);
      }
    }
  } finally { globalThis.fetch = previousFetch; }
});

test("app-created or Picker-authorized sheets still support grid and budget imports", async () => {
  const previousFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url) => {
    const path = String(url);
    urls.push(path);
    if (path.includes("/export?")) return new Response(new Uint8Array([1, 2, 3]));
    if (path.includes("/drive/v3/files/")) return Response.json({ name: "Synthetic sheet", mimeType: GOOGLE_SHEET_MIME, isAppAuthorized: true });
    if (path.includes("/values/")) return Response.json({ values: [["Name"], ["Synthetic row"]] });
    return Response.json({ properties: { title: "Synthetic sheet" }, sheets: [{ properties: { sheetId: 0, title: "Tab1" } }] });
  }) as typeof fetch;
  try {
    const grid = await readSheetGrid("synthetic-file-token", FILE_ID, null);
    assert.deepEqual(grid.headers, ["Name"]);
    assert.deepEqual(grid.rows, [["Synthetic row"]]);
    assert.match(urls[0], /isAppAuthorized/);
    const sheet = await exportGoogleSheet("synthetic-file-token", FILE_ID);
    assert.equal(sheet.name, "Synthetic sheet");
    assert.deepEqual([...sheet.xlsx], [1, 2, 3]);
    assert.equal(urls.filter((url) => url.includes("isAppAuthorized")).length, 2);
  } finally { globalThis.fetch = previousFetch; }
});


test("Assistant reads authorized spreadsheet tabs through the same per-file gate", async () => {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Synthetic tab").addRows([["Name"], ["Synthetic row"]]);
  const bytes = await workbook.xlsx.writeBuffer();
  const previousFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url) => {
    urls.push(String(url));
    return String(url).includes("/export?")
      ? new Response(new Uint8Array(bytes))
      : Response.json({ name: "Synthetic sheet", mimeType: GOOGLE_SHEET_MIME, isAppAuthorized: true });
  }) as typeof fetch;
  try {
    const result = await readSpreadsheet(FILE_ID, "synthetic-file-token");
    assert.equal(result.tabs, 1);
    assert.equal(result.text, "Synthetic tab\nName\nSynthetic row");
    assert.equal(urls.length, 2);
    assert.match(urls[0], /isAppAuthorized/);
    assert.match(urls[1], /export/);
  } finally { globalThis.fetch = previousFetch; }
});
