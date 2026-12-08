/**
 * The Google Sheets v4 REST API over plain fetch, for the live workspace
 * workbook (lib/google-sheets-workbook.ts) and sheet imports
 * (lib/google-sheets-import.ts). No SDK: every call is one documented
 * endpoint, and tests answer them with a stubbed fetch.
 *
 * Errors come back as GoogleSheetsError from lib/google-sheets.ts, whose
 * messages are written for the admin reading the card.
 */
import { GoogleSheetsError } from "@/lib/google-sheets";
import { logError } from "@/lib/logger";

export const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

/** A cell as written: text, a number, a boolean, or empty. */
export type SheetCell = string | number | boolean | null;

export type ColumnKind = "text" | "currency" | "date" | "number";

export interface SheetColumn {
  header: string;
  kind: ColumnKind;
}

export interface SheetTab {
  title: string;
  sheetId: number;
  rowCount: number;
  columnCount: number;
}

export const CURRENCY_PATTERN = '"$"#,##0.00;[Red]-"$"#,##0.00';
export const DATE_PATTERN = "yyyy-mm-dd";

/** Spreadsheet ids are URL-safe; reject anything else before it reaches a URL. */
export function isSpreadsheetId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(value);
}

/** The id out of a pasted Google Sheets link, or a bare id. */
export function spreadsheetIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{10,200})/);
  const candidate = fromUrl ? fromUrl[1] : trimmed;
  return isSpreadsheetId(candidate) ? candidate : null;
}

export function spreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
}

/** 0 -> A, 25 -> Z, 26 -> AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A sheet title quoted for A1 notation: 'Budget lines'!A1. */
export function quoteTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

/** Google's machine reason for a refusal, e.g. SERVICE_DISABLED. */
async function googleReason(response: Response): Promise<string | null> {
  const body = (await response.json().catch(() => null)) as {
    error?: { details?: Array<{ reason?: unknown }>; errors?: Array<{ reason?: unknown }> };
  } | null;
  const reason =
    body?.error?.details?.find((d) => typeof d.reason === "string")?.reason ??
    body?.error?.errors?.find((e) => typeof e.reason === "string")?.reason;
  return typeof reason === "string" ? reason : null;
}

export function failure(status: number, action: string, reason: string | null = null): GoogleSheetsError {
  // The Sheets API switched off in Production Engine's Google Cloud project.
  // Reconnecting cannot fix it, so the message must not send the admin there.
  if (status === 403 && (reason === "SERVICE_DISABLED" || reason === "accessNotConfigured")) {
    return new GoogleSheetsError(
      "Google Sheets isn't switched on for Production Engine yet. Your Google connection is fine; ask your Production Engine administrator to enable the Google Sheets API.",
      503,
    );
  }
  if (status === 401) {
    return new GoogleSheetsError("Google sign in expired. Reconnect Google and try again.", 409);
  }
  if (status === 403) {
    return new GoogleSheetsError(
      `Production Engine isn't allowed to ${action} that spreadsheet. Choose the sheet in the Google Drive file chooser. If needed, reconnect Google and allow access to files you use with Production Engine.`,
      403,
    );
  }
  if (status === 404) {
    return new GoogleSheetsError(
      `The spreadsheet could not be found. It may have been deleted or moved out of your Drive.`,
      404,
    );
  }
  if (status === 429) {
    return new GoogleSheetsError("Google Sheets is busy. Production Engine will try again shortly.", 503);
  }
  return new GoogleSheetsError("Google Sheets didn't respond. Try again in a moment.", 502);
}

async function call<T>(
  accessToken: string,
  url: string,
  action: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch {
    throw new GoogleSheetsError("Google Sheets didn't respond. Try again in a moment.", 502);
  }
  if (!response.ok) {
    const reason = await googleReason(response);
    logError(
      { route: "google-sheets-api", action, googleStatus: response.status, googleReason: reason },
      new Error(`Google Sheets ${action} refused: ${response.status} ${reason ?? "no reason"}`),
    );
    throw failure(response.status, action, reason);
  }
  return (await response.json().catch(() => ({}))) as T;
}

interface SheetProperties {
  sheetId?: number;
  title?: string;
  gridProperties?: { rowCount?: number; columnCount?: number };
}

interface SpreadsheetResource {
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{ properties?: SheetProperties }>;
}

function toTabs(list: Array<SheetProperties | undefined>): SheetTab[] {
  const tabs: SheetTab[] = [];
  for (const p of list) {
    if (!p || typeof p.sheetId !== "number" || typeof p.title !== "string") continue;
    tabs.push({
      title: p.title,
      sheetId: p.sheetId,
      rowCount: p.gridProperties?.rowCount ?? 0,
      columnCount: p.gridProperties?.columnCount ?? 0,
    });
  }
  return tabs;
}

function tabsOf(resource: SpreadsheetResource): SheetTab[] {
  return toTabs((resource.sheets ?? []).map((sheet) => sheet.properties));
}

/** Create a spreadsheet in the signed-in account's Drive with these tabs. */
export async function createSpreadsheet(
  accessToken: string,
  title: string,
  tabTitles: readonly string[],
): Promise<{ spreadsheetId: string; url: string; tabs: SheetTab[] }> {
  const body = {
    properties: { title },
    sheets: tabTitles.map((tabTitle, index) => ({
      properties: { title: tabTitle, index, gridProperties: { frozenRowCount: 1 } },
    })),
  };
  const created = await call<SpreadsheetResource>(accessToken, SHEETS_API, "create", {
    method: "POST",
    body,
  });
  if (!created.spreadsheetId) throw failure(502, "create");
  return {
    spreadsheetId: created.spreadsheetId,
    url: created.spreadsheetUrl ?? spreadsheetUrl(created.spreadsheetId),
    tabs: tabsOf(created),
  };
}

/** The spreadsheet's title and tabs. */
export async function getSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
): Promise<{ title: string; tabs: SheetTab[] }> {
  if (!isSpreadsheetId(spreadsheetId)) {
    throw new GoogleSheetsError("That isn't a Google Sheets link.", 400);
  }
  const fields = encodeURIComponent("properties.title,sheets.properties");
  const resource = await call<SpreadsheetResource>(
    accessToken,
    `${SHEETS_API}/${spreadsheetId}?fields=${fields}`,
    "open",
  );
  return { title: resource.properties?.title ?? "Google Sheet", tabs: tabsOf(resource) };
}

export async function batchUpdate(
  accessToken: string,
  spreadsheetId: string,
  requests: unknown[],
): Promise<{ replies?: Array<Record<string, unknown>> }> {
  if (requests.length === 0) return { replies: [] };
  return call(accessToken, `${SHEETS_API}/${spreadsheetId}:batchUpdate`, "update", {
    method: "POST",
    body: { requests },
  });
}

/** Add tabs that are missing (someone deleted one by hand). Returns the new tabs. */
export async function addTabs(
  accessToken: string,
  spreadsheetId: string,
  titles: readonly string[],
): Promise<SheetTab[]> {
  if (titles.length === 0) return [];
  const result = await batchUpdate(
    accessToken,
    spreadsheetId,
    titles.map((title) => ({
      addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
    })),
  );
  return toTabs(
    (result.replies ?? []).map(
      (reply) => (reply.addSheet as { properties?: SheetProperties } | undefined)?.properties,
    ),
  );
}

/**
 * Header row bold and frozen, and a number format on every currency and date
 * column. Idempotent, so every sync sends it and a hand-edited format comes
 * back.
 */
export function formatRequests(sheetId: number, columns: readonly SheetColumn[]): unknown[] {
  const requests: unknown[] = [
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
        fields: "gridProperties.frozenRowCount",
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true } } },
        fields: "userEnteredFormat.textFormat.bold",
      },
    },
  ];
  columns.forEach((column, index) => {
    if (column.kind !== "currency" && column.kind !== "date") return;
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 1, startColumnIndex: index, endColumnIndex: index + 1 },
        cell: {
          userEnteredFormat: {
            numberFormat:
              column.kind === "currency"
                ? { type: "CURRENCY", pattern: CURRENCY_PATTERN }
                : { type: "DATE", pattern: DATE_PATTERN },
          },
        },
        fields: "userEnteredFormat.numberFormat",
      },
    });
  });
  return requests;
}

/**
 * Replace a tab's contents. The new rows are written over the top first, from
 * A1, and only then is everything below and to the right of them cleared, so
 * a failure part way never leaves the tab empty or holding half a table: at
 * worst it holds the new rows over the tail of the old ones, and the next sync
 * finishes the job because the stored hash was not updated.
 */
export async function writeTab(
  accessToken: string,
  spreadsheetId: string,
  title: string,
  values: readonly (readonly SheetCell[])[],
): Promise<void> {
  const width = Math.max(1, ...values.map((row) => row.length));
  const height = values.length;
  const range = `${quoteTitle(title)}!A1:${columnLetter(width - 1)}${Math.max(1, height)}`;
  await call(
    accessToken,
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    "update",
    {
      method: "PUT",
      body: {
        range,
        majorDimension: "ROWS",
        values: values.map((row) => row.map((cell) => (cell === null ? "" : cell))),
      },
    },
  );
  await call(accessToken, `${SHEETS_API}/${spreadsheetId}/values:batchClear`, "update", {
    method: "POST",
    body: { ranges: remainderRanges(title, width, height) },
  });
}

/** Everything outside the block just written: the rows below, the columns right. */
export function remainderRanges(title: string, width: number, height: number): string[] {
  const quoted = quoteTitle(title);
  return [`${quoted}!A${height + 1}:ZZ`, `${quoted}!${columnLetter(width)}1:ZZ`];
}

/** Read a range as text, the way the sheet shows it. */
export async function readValues(
  accessToken: string,
  spreadsheetId: string,
  range: string,
): Promise<string[][]> {
  if (!isSpreadsheetId(spreadsheetId)) {
    throw new GoogleSheetsError("That isn't a Google Sheets link.", 400);
  }
  const body = await call<{ values?: unknown[][] }>(
    accessToken,
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`,
    "open",
  );
  return (body.values ?? []).map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))),
  );
}
