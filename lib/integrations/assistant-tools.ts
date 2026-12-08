import { tool, type ToolSet } from "ai";
import { authorizedSpreadsheetMetadata } from "@/lib/google-sheets";
import { z } from "zod";
import {
  findIntegrationConnection,
  hasConnectedIntegration,
  integrationMetadata,
  requireIntegrationAccessToken,
} from "@/lib/integrations/connection";
import {
  GOOGLE_DRIVE_FILE_SCOPE,
  normalizePickedDriveItems,
  type PickedDriveItem,
} from "@/lib/integrations/google-signin";
import {
  listFrameioComments,
  listFrameioShares,
  readFrameioFileVersions,
  searchFrameio,
} from "@/lib/integrations/frameio";

export const INTEGRATION_ASSISTANT_TOOL_NAMES = [
  "search_google_drive",
  "read_google_drive_file",
  "search_vimeo_videos",
  "read_vimeo_video",
  "list_vimeo_comments",
  "list_vimeo_text_tracks",
  "read_vimeo_transcript",
  "search_frameio",
  "read_frameio_file_versions",
  "list_frameio_comments",
  "list_frameio_share_links",
] as const;

/**
 * The Frame.io account to read. The sign-in stored every account the person
 * can reach; the first is the default and the model may name another.
 */
async function frameioAccess(accountId?: string) {
  const accessToken = await requireIntegrationAccessToken("frameio");
  const row = await findIntegrationConnection("frameio");
  const ids = integrationMetadata(row?.metadata).frameioAccountIds;
  const known = Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [];
  const chosen = accountId?.trim() || known[0];
  if (!chosen) {
    throw new Error(
      "Frame.io is connected but no Frame.io account was found. Ask the user to reconnect Frame.io in Settings, Integrations.",
    );
  }
  if (known.length > 0 && !known.includes(chosen)) {
    throw new Error("That Frame.io account is not part of this connection");
  }
  return { accessToken, accountId: chosen };
}

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const VIMEO_API = "https://api.vimeo.com";
const MAX_TEXT_LENGTH = 30_000;

async function providerJson(
  url: string,
  accessToken: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error("The connected service could not complete that read");
  }
  return payload && typeof payload === "object"
    ? (payload as Record<string, unknown>)
    : {};
}

async function providerText(url: string, accessToken: string): Promise<string> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error("The connected service could not read that file");
  }
  // One character past the budget, which is all clampContent needs to tell a
  // file that just fits from one that was cut.
  return (await response.text()).slice(0, MAX_TEXT_LENGTH + 1);
}

async function providerBuffer(
  url: string,
  accessToken: string,
): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error("The connected service could not read that file");
  }
  return Buffer.from(await response.arrayBuffer());
}

function clampContent(value: string): { content: string; truncated: boolean } {
  return value.length > MAX_TEXT_LENGTH
    ? { content: value.slice(0, MAX_TEXT_LENGTH), truncated: true }
    : { content: value, truncated: false };
}

function driveQuery(query: string): string {
  const escaped = query.replaceAll("'", "\\'");
  return `trashed = false and fullText contains '${escaped}'`;
}

const DRIVE_SEARCH_FIELDS =
  "files(id,name,mimeType,modifiedTime,webViewLink,description,size,owners(displayName,emailAddress))";

/**
 * What the Drive connection is allowed to see. Under drive.file Google shows
 * Production Engine only the files and folders the customer chose in the
 * Picker, so a search that finds nothing may simply mean nothing was chosen.
 */
async function driveAccess(): Promise<{
  limited: boolean;
  picked: PickedDriveItem[];
}> {
  const row = await findIntegrationConnection("google_drive");
  const metadata = integrationMetadata(row?.metadata);
  const scopes = Array.isArray(metadata.grantedScopes)
    ? metadata.grantedScopes
    : [];
  return {
    limited:
      scopes.includes(GOOGLE_DRIVE_FILE_SCOPE) &&
      !scopes.includes("https://www.googleapis.com/auth/drive.readonly"),
    picked: normalizePickedDriveItems(metadata.pickedItems),
  };
}

export function driveAccessNote({
  limited,
  picked,
  found,
  folderChildrenFound,
}: {
  limited: boolean;
  picked: PickedDriveItem[];
  found: number;
  folderChildrenFound: number | null;
}): string | null {
  if (!limited) return null;
  if (picked.length === 0) {
    return "Production Engine can only see Drive files the workspace has chosen, and none have been chosen yet. Ask the user to open Settings, Integrations and use Choose Drive files or folders on the Google Drive row.";
  }
  const folders = picked.filter((item) => item.isFolder);
  if (folders.length > 0 && folderChildrenFound === 0) {
    return `Production Engine can only see Drive files the workspace has chosen. Google did not show any files inside the chosen folders (${folders
      .map((item) => item.name)
      .join(", ")}), so choose the files themselves in Choose Drive files or folders if they are missing.`;
  }
  if (found === 0) {
    return "Nothing matched in the Drive files this workspace has chosen. If the file exists, ask the user to add it with Choose Drive files or folders on the Google Drive row.";
  }
  return "Results cover only the Drive files and folders this workspace has chosen.";
}

/**
 * Google's own formats that export straight to plain text.
 *
 * A treatment and a brand book are decks far more often than they are
 * documents, and Slides exports to text/plain by the same call Docs already
 * used. Leaving it out meant Assistant Producer could find the deck the card
 * promises and then read nothing out of it.
 */
export const DRIVE_TEXT_EXPORTS: Readonly<Record<string, string>> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.presentation": "text/plain",
};

/** Named so an unreadable file says what it is instead of going quiet. */
const DRIVE_TYPE_LABELS: Readonly<Record<string, string>> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "Word document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "PowerPoint deck",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    "Excel workbook",
  "application/vnd.google-apps.form": "Google Form",
  "application/vnd.google-apps.drawing": "Google Drawing",
};

const SHEETS_WORKBOOK_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function sheetCellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const rich = value as { text?: string; result?: unknown; hyperlink?: string };
    return String(rich.text ?? rich.result ?? rich.hyperlink ?? "");
  }
  return String(value);
}

/**
 * Read every tab of a Google Sheet.
 *
 * Drive's text/csv export returns the FIRST TAB ONLY. A production budget or
 * a shooting schedule is almost never one tab, so exporting to CSV answered
 * questions about tab one and said nothing about the rest, which is worse than
 * refusing: the number looked whole. Exporting the workbook instead and
 * walking its sheets is the same thing lib/intake-document-extraction.ts
 * already does with ExcelJS for an uploaded .xlsx.
 *
 * ExcelJS is loaded here rather than at module scope because every Assistant
 * Producer turn imports this file and almost none of them open a spreadsheet.
 */
export async function readSpreadsheet(
  fileId: string,
  accessToken: string,
): Promise<{ text: string; tabs: number }> {
  await authorizedSpreadsheetMetadata(accessToken, fileId);
  const buffer = await providerBuffer(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(SHEETS_WORKBOOK_MIME)}`,
    accessToken,
  );
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const parts: string[] = [];
  for (const sheet of workbook.worksheets) {
    const rows: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      const cells = values.map((value) => sheetCellText(value).trim());
      if (cells.some(Boolean)) rows.push(cells.join(" | "));
    });
    if (rows.length) parts.push(`${sheet.name}\n${rows.join("\n")}`);
  }
  return { text: parts.join("\n\n").trim(), tabs: workbook.worksheets.length };
}

async function readDriveFile(fileId: string) {
  const accessToken = await requireIntegrationAccessToken("google_drive");
  const fields = [
    "id",
    "name",
    "mimeType",
    "modifiedTime",
    "webViewLink",
    "description",
    "size",
  ].join(",");
  const metadata = await providerJson(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`,
    accessToken,
  );
  const mimeType =
    typeof metadata.mimeType === "string" ? metadata.mimeType : "";
  const exportMime = DRIVE_TEXT_EXPORTS[mimeType];
  let raw: string | null = null;
  let tabs = 0;
  if (exportMime) {
    raw = await providerText(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportMime)}`,
      accessToken,
    );
  } else if (mimeType === "application/vnd.google-apps.spreadsheet") {
    const sheet = await readSpreadsheet(fileId, accessToken);
    raw = sheet.text;
    tabs = sheet.tabs;
  } else if (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/xml"
  ) {
    raw = await providerText(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      accessToken,
    );
  }
  return {
    ...metadata,
    content: raw === null ? null : clampContent(raw).content,
    contentNote: driveContentNote(mimeType, raw, tabs),
  };
}

/** Say what was read, or what was not and why, in the reader's own terms. */
export function driveContentNote(
  mimeType: string,
  raw: string | null,
  tabs: number,
): string {
  if (raw === null) {
    const label = DRIVE_TYPE_LABELS[mimeType];
    return label
      ? `This is a ${label}. Its text was not read, so only the details above and the viewing link are available.`
      : "This file type is available as metadata and a viewing link only.";
  }
  if (raw.length === 0) {
    return "This file was read and holds no text.";
  }
  const sheetNote =
    tabs > 0
      ? `Every tab was read (${tabs} in total), each under its own name. `
      : "";
  return clampContent(raw).truncated
    ? `${sheetNote}Only the first ${MAX_TEXT_LENGTH.toLocaleString("en-US")} characters are included; the file is longer.`
    : `${sheetNote}The full text is included.`;
}

function vimeoVideoId(value: string): string {
  const match = value.match(/(?:videos\/)?(\d+)$/);
  if (!match?.[1]) throw new Error("A valid Vimeo video ID is required");
  return match[1];
}

export interface TranscriptCue {
  /** Zero-padded HH:MM:SS start time, so a reader can cite the moment. */
  time: string;
  /** The `<v Name>` this cue was spoken by, where the file names one. */
  speaker: string | null;
  text: string;
}

/** Far above any real caption file, and far below anything worth parsing. */
const CAPTION_FILE_LIMIT = 2_000_000;

const CUE_TIMING = /^(\S+)[ \t]+-->[ \t]+(\S+)/;
const NON_CUE_BLOCK = /^(WEBVTT|NOTE|STYLE|REGION)\b/;

/** WebVTT escapes exactly these. `&amp;` decodes last so `&amp;lt;` stays literal. */
function decodeVttEscapes(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lrm;", "")
    .replaceAll("&rlm;", "")
    .replaceAll("&amp;", "&");
}

/**
 * `<v Ana Reyes>` opens a cue with who is speaking. It is stripped with the
 * rest of the cue spans a moment later, so it is read off first: on a client
 * review the question is rarely just what was said, it is who said it.
 */
function cueSpeaker(line: string): string | null {
  return /^<v(?:\.[^\s>]+)*[ \t]+([^>]+)>/.exec(line.trim())?.[1].trim() || null;
}

/** `00:01:07.480` and `01:07.480` both read back as `00:01:07`. */
function cueTimecode(raw: string): string {
  const parts = raw.split(/[.,]/)[0].split(":");
  while (parts.length < 3) parts.unshift("0");
  return parts
    .slice(-3)
    .map((part) => part.padStart(2, "0"))
    .join(":");
}

/**
 * Turn a WebVTT caption file into readable, timecoded lines.
 *
 * Vimeo's /texttracks endpoint hands back track descriptors and nothing else,
 * so the spoken words exist nowhere but the WebVTT file behind each track's
 * `link`. Everything here that is not a spoken word gets dropped: the WEBVTT
 * header and its metadata, NOTE / STYLE / REGION blocks, cue identifiers, and
 * the inline cue spans (`<v Speaker>`, `<00:00:02.000>`) that a caption
 * renderer understands and a reader does not.
 */
export function parseWebVtt(vtt: string): TranscriptCue[] {
  const blocks = vtt
    .replace(/^\uFEFF/, "")
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split(/\n[ \t]*\n/);
  const cues: TranscriptCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((line) => line.trim().length > 0);
    if (lines.length === 0 || NON_CUE_BLOCK.test(lines[0].trim())) continue;
    const timingIndex = lines.findIndex((line) => CUE_TIMING.test(line.trim()));
    if (timingIndex < 0) continue;
    const start = CUE_TIMING.exec(lines[timingIndex].trim())?.[1];
    const body = lines.slice(timingIndex + 1);
    const speaker = cueSpeaker(body[0] ?? "");
    const text = decodeVttEscapes(body.join(" ").replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!start || text.length === 0) continue;
    // Auto-generated captions roll a sentence forward across consecutive
    // cues, repeating it whole each time. The first cue is where it was
    // said; the repeats only spend the budget formatTranscript is cutting to.
    const previous = cues[cues.length - 1];
    if (previous && previous.text === text && previous.speaker === speaker) {
      continue;
    }
    cues.push({ time: cueTimecode(start), speaker, text });
  }
  return cues;
}

/** Cut on a cue boundary, so the last line a reader sees is a whole line. */
export function formatTranscript(cues: readonly TranscriptCue[]): {
  text: string;
  truncated: boolean;
} {
  const full = cues
    .map(
      (cue) =>
        `[${cue.time}] ${cue.speaker ? `${cue.speaker}: ` : ""}${cue.text}`,
    )
    .join("\n");
  if (full.length <= MAX_TEXT_LENGTH) return { text: full, truncated: false };
  const clipped = full.slice(0, MAX_TEXT_LENGTH);
  const lastBreak = clipped.lastIndexOf("\n");
  return {
    text: lastBreak > 0 ? clipped.slice(0, lastBreak) : clipped,
    truncated: true,
  };
}

interface VimeoTextTrack {
  language: string | null;
  name: string | null;
  type: string | null;
  active: boolean;
  link: string | null;
}

function normalizeTextTracks(
  payload: Record<string, unknown>,
): VimeoTextTrack[] {
  const rows = Array.isArray(payload.data) ? payload.data : [];
  return rows
    .filter(
      (row): row is Record<string, unknown> =>
        !!row && typeof row === "object" && !Array.isArray(row),
    )
    .map((row) => ({
      language: typeof row.language === "string" ? row.language : null,
      name: typeof row.name === "string" ? row.name : null,
      type: typeof row.type === "string" ? row.type : null,
      active: row.active === true,
      link: typeof row.link === "string" ? row.link : null,
    }));
}

/** "en" answers an "en-US" track, and the reverse, but "fr" never does. */
function languageMatches(track: string | null, requested: string): boolean {
  if (!track) return false;
  const have = track.toLowerCase();
  const want = requested.trim().toLowerCase();
  return have === want || have.split("-")[0] === want.split("-")[0];
}

function selectTextTrack(
  tracks: readonly VimeoTextTrack[],
  language: string | undefined,
): VimeoTextTrack | null {
  const readable = tracks.filter((track) => track.link);
  if (readable.length === 0) return null;
  const requested = language?.trim();
  if (requested) {
    const exact = readable.find(
      (track) => track.language?.toLowerCase() === requested.toLowerCase(),
    );
    if (exact) return exact;
    const related = readable.find((track) =>
      languageMatches(track.language, requested),
    );
    if (related) return related;
  }
  return readable.find((track) => track.active) ?? readable[0];
}

/*
 * The `link` on a text track is a pre-signed URL on a Vimeo CDN host, not an
 * API endpoint. It carries its own expiring signature, which is why no
 * Authorization header goes with it: attaching the workspace's bearer token
 * would hand this tenant's Vimeo credential to a different origin and buy
 * nothing back.
 */
async function fetchCaptionFile(link: string): Promise<string> {
  if (!link.startsWith("https://")) {
    throw new Error("The connected service returned an unusable caption link");
  }
  const response = await fetch(link);
  if (!response.ok) {
    throw new Error("The connected service could not read that caption file");
  }
  // Bounds the parse, not the download: a caption file large enough to matter
  // here is malformed, and the transcript is cut to MAX_TEXT_LENGTH anyway.
  return (await response.text()).slice(0, CAPTION_FILE_LIMIT);
}

async function readVimeoTranscript(videoId: string, language?: string) {
  const accessToken = await requireIntegrationAccessToken("vimeo");
  const id = vimeoVideoId(videoId);
  const tracks = normalizeTextTracks(
    await providerJson(`${VIMEO_API}/videos/${id}/texttracks`, accessToken),
  );
  const availableTracks = tracks.map(({ language: trackLanguage, name, type, active }) => ({
    language: trackLanguage,
    name,
    type,
    active,
  }));
  const track = selectTextTrack(tracks, language);
  if (!track?.link) {
    return {
      videoId: id,
      requestedLanguage: language ?? null,
      hasTranscript: false,
      track: null,
      availableTracks,
      transcript: null,
      contentNote:
        tracks.length === 0
          ? "This video has no caption or transcript track on Vimeo, so there is no transcript to read."
          : "This video lists caption tracks, but none of them carry a readable caption file.",
    };
  }

  const cues = parseWebVtt(await fetchCaptionFile(track.link));
  const { text, truncated } = formatTranscript(cues);
  const notes: string[] = [];
  if (language && !languageMatches(track.language, language)) {
    notes.push(
      `No ${language} track is published for this video, so the ${track.language ?? "default"} track was read instead.`,
    );
  }
  if (cues.length === 0) {
    notes.push("The caption file for this track carries no readable cue text.");
  }
  if (truncated) {
    notes.push(
      `The transcript runs past ${MAX_TEXT_LENGTH.toLocaleString("en-US")} characters and was cut off at a caption boundary.`,
    );
  }
  if (notes.length === 0) {
    notes.push("The full transcript is included, one line per caption cue.");
  }
  return {
    videoId: id,
    requestedLanguage: language ?? null,
    hasTranscript: cues.length > 0,
    track: {
      language: track.language,
      name: track.name,
      type: track.type,
      active: track.active,
    },
    availableTracks,
    transcript: text,
    contentNote: notes.join(" "),
  };
}

export async function buildIntegrationAssistantTools({
  tenantId,
}: {
  tenantId: string;
}): Promise<ToolSet> {
  // The ambient tenant scope enforces isolation; retaining tenantId here makes
  // the caller's ownership boundary explicit alongside the project tools.
  void tenantId;
  const [driveConnected, vimeoConnected, frameioConnected] = await Promise.all([
    hasConnectedIntegration("google_drive"),
    hasConnectedIntegration("vimeo"),
    hasConnectedIntegration("frameio"),
  ]);
  const driveTools: ToolSet = driveConnected
    ? {
        search_google_drive: tool({
          description:
            "Search the connected Google Drive for production files. When the connection is limited to files the workspace chose, the result carries accessNote; relay it. Read-only.",
          inputSchema: z.object({
            query: z.string().trim().min(1),
            limit: z.number().int().min(1).max(50).optional(),
          }),
          execute: async ({ query, limit = 20 }) => {
            const accessToken =
              await requireIntegrationAccessToken("google_drive");
            const search = (q: string) =>
              providerJson(
                `${DRIVE_API}/files?${new URLSearchParams({
                  q,
                  pageSize: String(limit),
                  orderBy: "modifiedTime desc",
                  fields: DRIVE_SEARCH_FIELDS,
                  spaces: "drive",
                  corpora: "allDrives",
                  includeItemsFromAllDrives: "true",
                  supportsAllDrives: "true",
                })}`,
                accessToken,
              );
            const access = await driveAccess();
            const result = await search(driveQuery(query));
            const files = Array.isArray(result.files)
              ? (result.files as Array<Record<string, unknown>>)
              : [];
            // Under drive.file, Google decides whether a chosen folder's
            // children are visible. Ask directly rather than assume either way.
            let folderChildrenFound: number | null = null;
            const folders = access.limited
              ? access.picked.filter((item) => item.isFolder).slice(0, 10)
              : [];
            if (folders.length > 0) {
              folderChildrenFound = 0;
              const seen = new Set(files.map((file) => file.id));
              for (const folder of folders) {
                const children = await search(
                  `'${folder.id}' in parents and ${driveQuery(query)}`,
                ).catch(() => ({ files: [] }));
                const list = Array.isArray(children.files)
                  ? (children.files as Array<Record<string, unknown>>)
                  : [];
                folderChildrenFound += list.length;
                for (const file of list) {
                  if (!seen.has(file.id)) {
                    seen.add(file.id);
                    files.push(file);
                  }
                }
              }
            }
            const accessNote = driveAccessNote({
              limited: access.limited,
              picked: access.picked,
              found: files.length,
              folderChildrenFound,
            });
            return {
              ...result,
              files: files.slice(0, limit),
              ...(accessNote ? { accessNote } : {}),
            };
          },
        }),
        read_google_drive_file: tool({
          description:
            "Read metadata and supported text content from a connected Google Drive file. Read-only.",
          inputSchema: z.object({ fileId: z.string().trim().min(1) }),
          execute: async ({ fileId }) => readDriveFile(fileId),
        }),
      }
    : {};

  const vimeoTools: ToolSet = vimeoConnected
    ? {
        search_vimeo_videos: tool({
          description:
            "Search videos in the connected Vimeo account. Read-only.",
          inputSchema: z.object({
            query: z.string().trim().min(1),
            limit: z.number().int().min(1).max(50).optional(),
          }),
          execute: async ({ query, limit = 20 }) => {
            const accessToken = await requireIntegrationAccessToken("vimeo");
            const params = new URLSearchParams({
              query,
              per_page: String(limit),
              sort: "date",
              direction: "desc",
              fields:
                "data.uri,data.name,data.description,data.link,data.duration,data.created_time,data.modified_time,data.stats,data.privacy",
            });
            return providerJson(
              `${VIMEO_API}/me/videos?${params}`,
              accessToken,
            );
          },
        }),
        read_vimeo_video: tool({
          description:
            "Read details and viewing data for a Vimeo video. Read-only.",
          inputSchema: z.object({ videoId: z.string().trim().min(1) }),
          execute: async ({ videoId }) => {
            const accessToken = await requireIntegrationAccessToken("vimeo");
            return providerJson(
              `${VIMEO_API}/videos/${vimeoVideoId(videoId)}`,
              accessToken,
            );
          },
        }),
        list_vimeo_comments: tool({
          description: "Read comments on a Vimeo video. Read-only.",
          inputSchema: z.object({
            videoId: z.string().trim().min(1),
            limit: z.number().int().min(1).max(100).optional(),
          }),
          execute: async ({ videoId, limit = 50 }) => {
            const accessToken = await requireIntegrationAccessToken("vimeo");
            return providerJson(
              `${VIMEO_API}/videos/${vimeoVideoId(videoId)}/comments?per_page=${limit}`,
              accessToken,
            );
          },
        }),
        list_vimeo_text_tracks: tool({
          description:
            "List which caption and transcript tracks exist for a Vimeo video. Returns track descriptors only, no words; use read_vimeo_transcript for the spoken text. Read-only.",
          inputSchema: z.object({ videoId: z.string().trim().min(1) }),
          execute: async ({ videoId }) => {
            const accessToken = await requireIntegrationAccessToken("vimeo");
            return providerJson(
              `${VIMEO_API}/videos/${vimeoVideoId(videoId)}/texttracks`,
              accessToken,
            );
          },
        }),
        read_vimeo_transcript: tool({
          description:
            "Read what is said in a Vimeo video, from its caption track. Returns the spoken text one line per cue, each prefixed with its HH:MM:SS start time so a moment can be cited. Read-only.",
          inputSchema: z.object({
            videoId: z.string().trim().min(1),
            language: z.string().trim().min(1).optional(),
          }),
          execute: async ({ videoId, language }) =>
            readVimeoTranscript(videoId, language),
        }),
      }
    : {};

  const accountIdInput = z.string().trim().min(1).optional();
  const frameioTools: ToolSet = frameioConnected
    ? {
        search_frameio: tool({
          description:
            "Find a cut, edit, version, folder or project in the connected Frame.io by name, for example 'cut 2', 'rough cut' or a client name. Returns ids for the other Frame.io tools. Use this first whenever the user asks about a cut, a review, client notes or feedback in Frame.io. Read-only.",
          inputSchema: z.object({
            query: z.string().trim().min(1),
            kind: z.enum(["all", "files", "projects"]).optional(),
            limit: z.number().int().min(1).max(50).optional(),
            accountId: accountIdInput,
          }),
          execute: async ({ query, kind, limit, accountId }) =>
            searchFrameio({ ...(await frameioAccess(accountId)), query, kind, limit }),
        }),
        read_frameio_file_versions: tool({
          description:
            "Read a Frame.io file's details, its review status fields and every version in its version stack (v1, v2, and so on). Use for 'what is the latest version', 'is cut 3 approved', or 'how many versions went to the client'. Read-only.",
          inputSchema: z.object({
            fileId: z.string().trim().min(1),
            accountId: accountIdInput,
          }),
          execute: async ({ fileId, accountId }) =>
            readFrameioFileVersions({ ...(await frameioAccess(accountId)), fileId }),
        }),
        list_frameio_comments: tool({
          description:
            "Read the review comments on a Frame.io file, each with its timecode, author and text, oldest first. Use for 'what did the client say on cut 2', notes, feedback or change requests. Find the file with search_frameio first. Read-only.",
          inputSchema: z.object({
            fileId: z.string().trim().min(1),
            limit: z.number().int().min(1).max(100).optional(),
            accountId: accountIdInput,
          }),
          execute: async ({ fileId, limit, accountId }) =>
            listFrameioComments({ ...(await frameioAccess(accountId)), fileId, limit }),
        }),
        list_frameio_share_links: tool({
          description:
            "List the share and review links on a Frame.io project, with the link, whether it is on, when it expires and when a reviewer last viewed it. Use for 'send me the review link' or 'did the client open it'. Read-only.",
          inputSchema: z.object({
            projectId: z.string().trim().min(1),
            limit: z.number().int().min(1).max(50).optional(),
            accountId: accountIdInput,
          }),
          execute: async ({ projectId, limit, accountId }) =>
            listFrameioShares({ ...(await frameioAccess(accountId)), projectId, limit }),
        }),
      }
    : {};

  return { ...driveTools, ...vimeoTools, ...frameioTools };
}
