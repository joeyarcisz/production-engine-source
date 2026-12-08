/**
 * Google Sheets through the workspace's existing Google sign in.
 *
 * Both directions ride on the drive.file scope Production Engine already holds,
 * so connecting Google never asks for more: Drive turns an uploaded .xlsx into
 * a native Sheet (the file is then ours to see), and exports a Sheet the
 * customer picked back to .xlsx for the same parser every Excel import uses.
 */

export const GOOGLE_SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const MAX_EXPORT_BYTES = 10 * 1024 * 1024;

export class GoogleSheetsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Drive file ids are URL-safe; reject anything else before it reaches a URL. */
export function isDriveFileId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,200}$/.test(value);
}

function failure(status: number, action: string): GoogleSheetsError {
  if (status === 401) {
    return new GoogleSheetsError("Google sign in expired. Reconnect Google and try again.", 409);
  }
  if (status === 403) {
    return new GoogleSheetsError(
      "Choose the spreadsheet in the Google Drive file chooser. If file access is missing, reconnect Google and allow access to files you use with Production Engine.",
      403,
    );
  }
  if (status === 404) {
    return new GoogleSheetsError(
      `Production Engine can't ${action} that sheet. Choose it again from Google Drive.`,
      404,
    );
  }
  return new GoogleSheetsError(`Google Sheets didn't respond. Try again in a moment.`, 502);
}

/** Upload an .xlsx as a new native Google Sheet. Returns its id and link. */
export async function createGoogleSheet(
  accessToken: string,
  name: string,
  xlsx: Buffer,
): Promise<{ id: string; url: string }> {
  const boundary = `pe${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ name, mimeType: GOOGLE_SHEET_MIME });
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
        `--${boundary}\r\nContent-Type: ${XLSX_MIME}\r\n\r\n`,
    ),
    xlsx,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const response = await fetch(
    `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,webViewLink&supportsAllDrives=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!response.ok) throw failure(response.status, "create");
  const file = (await response.json()) as { id?: string; webViewLink?: string };
  if (!file.id) throw failure(502, "create");
  return {
    id: file.id,
    url: file.webViewLink ?? `https://docs.google.com/spreadsheets/d/${file.id}/edit`,
  };
}

/**
 * Google, not a browser-supplied ID or stored broad scope, proves file access.
 * isAppAuthorized is true for files this app created or the user opened with it.
 * Keep this check for legacy tokens that can otherwise read arbitrary files.
 */
export async function authorizedSpreadsheetMetadata(accessToken: string, fileId: string) {
  if (!isDriveFileId(fileId)) throw new GoogleSheetsError("That isn't a Google Sheet.", 400);
  const response = await fetch(
    `${DRIVE_API}/files/${fileId}?fields=name,mimeType,isAppAuthorized&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) throw failure(response.status, "open");
  const meta = (await response.json()) as { name?: string; mimeType?: string; isAppAuthorized?: unknown } | null;
  if (meta?.isAppAuthorized !== true) {
    throw new GoogleSheetsError("Choose this spreadsheet in the Google Drive file chooser before importing it.", 403);
  }
  if (meta.mimeType !== GOOGLE_SHEET_MIME && meta.mimeType !== XLSX_MIME) {
    throw new GoogleSheetsError("That file isn't a spreadsheet. Choose a Google Sheet.", 400);
  }
  return meta;
}

/** Download an app-created or explicitly selected spreadsheet as .xlsx. */
export async function exportGoogleSheet(
  accessToken: string,
  fileId: string,
): Promise<{ name: string; xlsx: Buffer }> {
  const meta = await authorizedSpreadsheetMetadata(accessToken, fileId);
  const headers = { Authorization: `Bearer ${accessToken}` };
  const url =
    meta.mimeType === GOOGLE_SHEET_MIME
      ? `${DRIVE_API}/files/${fileId}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`
      : `${DRIVE_API}/files/${fileId}?alt=media&supportsAllDrives=true`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw failure(response.status, "open");
  const xlsx = Buffer.from(await response.arrayBuffer());
  if (xlsx.byteLength > MAX_EXPORT_BYTES) {
    throw new GoogleSheetsError("That sheet is larger than 10 MB. Trim it and try again.", 413);
  }
  return { name: meta.name ?? "Google Sheet", xlsx };
}
