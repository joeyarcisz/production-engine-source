import { parse as parseCsvSync } from "csv-parse/sync";
import type { ContactCandidate } from "@/lib/contacts-dedup";

/**
 * Parse a producer-uploaded contacts file (vCard or CSV) into the same
 * ContactCandidate shape the OAuth syncs use. Lets the contacts-dedup
 * engine handle dedup/upsert without caring whether the rows came from
 * a file upload or a Google People API page.
 *
 * Three sources supported:
 *   - vCard 3.0 / 4.0 (.vcf): Apple Contacts, Outlook, Android exports
 *   - Google Contacts CSV: contacts.google.com → Export → Google CSV
 *   - Outlook CSV: Outlook desktop or outlook.com → Export
 *
 * Format detection is by content (vCard files start with BEGIN:VCARD; CSV
 * files we sniff for Google vs Outlook column names). The .vcf / .csv
 * filename extension is a hint, not the source of truth, because users
 * sometimes rename files or paste contents directly.
 *
 * Per-row failures don't kill the parse: any row that throws is collected
 * in `errors` and the rest of the file still imports. Matches the row-level
 * try/catch semantics of lib/contacts-sync.ts.
 */

export type ContactImportFormat = "vcard" | "google_csv" | "outlook_csv";

/**
 * Thrown for file-level parse failures with copy authored for the producer
 * (bad format, empty file, unrecognized columns). The route layer may pass
 * `message` straight into the 400 response body. Third-party parser errors
 * (csv-parse internals) are deliberately NOT wrapped in this class, so the
 * route can tell authored copy apart from raw library text.
 */
export class ContactsFileParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContactsFileParseError";
  }
}

export interface ContactImportResult {
  format: ContactImportFormat;
  candidates: ContactCandidate[];
  /** Per-row parse errors. The caller can surface a "X rows skipped" count. */
  errors: string[];
}

/**
 * Parse a contacts file. Throws when the format cannot be detected; callers
 * should treat that as a 400 (bad file) at the route layer.
 */
export function parseContactsFile(text: string): ContactImportResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new ContactsFileParseError("File is empty");
  }
  // vCard: every card begins with BEGIN:VCARD. Case-insensitive per RFC 6350.
  if (/^BEGIN:VCARD/i.test(trimmed)) {
    return parseVCard(text);
  }
  // CSV: must have at least one comma. Without one, csv-parse would
  // happily treat the input as a single header row with no data, which
  // returns the cryptic "CSV has no data rows" message for files that
  // were never CSV in the first place (a stray .txt, a PDF, a Word doc).
  // Pre-check for a comma so unknown formats get a clearer error.
  if (!trimmed.includes(",")) {
    throw new ContactsFileParseError(
      "Unrecognized file format. Expected a .vcf (vCard) or .csv export from Google Contacts, Outlook, or Apple Contacts.",
    );
  }
  return parseCsv(text);
}

// ──────────────────────────────────────────────────────────
// vCard parser
// ──────────────────────────────────────────────────────────

/**
 * Split a vCard file into individual cards. Cards are concatenated
 * BEGIN:VCARD ... END:VCARD blocks. We're lenient about line endings
 * (CRLF, LF, or CR) and case (RFC 6350 says properties are case-insensitive).
 */
function splitVcardBlocks(text: string): string[] {
  // Normalize line endings so the regex below behaves the same on every
  // platform's export. iOS exports CRLF; Android exports LF.
  const normalized = text.replace(/\r\n?/g, "\n");
  const cardRegex = /BEGIN:VCARD([\s\S]*?)END:VCARD/gi;
  return Array.from(normalized.matchAll(cardRegex), (m) => m[1].trim());
}

/**
 * Unfold a vCard's logical lines. RFC 6350 line-folding: a line that
 * starts with whitespace continues the previous logical line. The
 * continuation character (space or tab) is dropped on rejoin.
 */
function unfoldLines(block: string): string[] {
  const raw = block.split("\n");
  const logical: string[] = [];
  for (const line of raw) {
    if (line.length === 0) continue;
    if ((line.startsWith(" ") || line.startsWith("\t")) && logical.length > 0) {
      logical[logical.length - 1] += line.slice(1);
    } else {
      logical.push(line);
    }
  }
  return logical;
}

/** Split a vCard line into { property, params, value }. */
interface VcardLine {
  property: string;
  params: Map<string, string[]>;
  value: string;
}

function parseVcardLine(line: string): VcardLine | null {
  const colonIdx = line.indexOf(":");
  if (colonIdx === -1) return null;
  const head = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);

  // head is `PROPERTY[;PARAM=VALUE[,VALUE]][;PARAM2=...]`.
  const parts = head.split(";");
  const property = parts[0].toUpperCase();
  const params = new Map<string, string[]>();
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) {
      // Apple sometimes emits bare TYPE values like `TEL;CELL:...`. Treat
      // the bare token as a TYPE value.
      const existing = params.get("TYPE") ?? [];
      existing.push(part.toUpperCase());
      params.set("TYPE", existing);
    } else {
      const key = part.slice(0, eqIdx).toUpperCase();
      const values = part
        .slice(eqIdx + 1)
        .split(",")
        .map((v) => v.toUpperCase());
      const existing = params.get(key) ?? [];
      params.set(key, [...existing, ...values]);
    }
  }
  return { property, params, value };
}

/**
 * Decode a vCard string value. vCard 3.0 escapes commas, semicolons,
 * backslashes and newlines with backslash. Quoted-printable encoding is
 * rare today but still in older Outlook exports, so we handle it too.
 */
function decodeVcardValue(value: string, params: Map<string, string[]>): string {
  let v = value;
  const encoding = params.get("ENCODING")?.[0];
  if (encoding === "QUOTED-PRINTABLE") {
    v = v.replace(/=([0-9A-F]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
  }
  return v
    .replace(/\\n/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

interface PhonePick {
  value: string;
  isMobile: boolean;
  isWork: boolean;
}

function classifyPhone(line: VcardLine): PhonePick {
  const types = (line.params.get("TYPE") ?? []).map((t) => t.toUpperCase());
  return {
    value: decodeVcardValue(line.value, line.params).trim(),
    isMobile: types.some((t) => t === "CELL" || t === "MOBILE"),
    isWork: types.some(
      (t) => t === "WORK" || t === "BUSINESS" || t === "OFFICE",
    ),
  };
}

function classifyUrl(value: string): "instagram" | "linkedin" | "website" {
  const v = value.toLowerCase();
  if (v.includes("instagram.com")) return "instagram";
  if (v.includes("linkedin.com")) return "linkedin";
  return "website";
}

function extractInstagramHandle(url: string): string | null {
  const match = url.match(/instagram\.com\/([^/?#]+)/i);
  if (!match) return null;
  const handle = match[1].replace(/^@/, "");
  return handle.length > 0 ? handle : null;
}

const EMAIL_SHAPED = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailFromDisplayName(name: string): string | null {
  const trimmed = name.trim();
  return EMAIL_SHAPED.test(trimmed) ? trimmed : null;
}

/** Parse a single vCard block into a ContactCandidate or null. */
function parseSingleVcard(block: string): ContactCandidate | null {
  const lines = unfoldLines(block);

  let fnName: string | null = null;
  let givenName: string | null = null;
  let familyName: string | null = null;
  const phones: PhonePick[] = [];
  const emails: string[] = [];
  let city: string | null = null;
  let state: string | null = null;
  let country: string | null = null;
  let instagramHandle: string | null = null;
  let linkedinUrl: string | null = null;
  let website: string | null = null;

  for (const raw of lines) {
    const parsed = parseVcardLine(raw);
    if (!parsed) continue;
    const { property, params } = parsed;
    const value = decodeVcardValue(parsed.value, params);
    if (property === "FN") {
      const v = value.trim();
      if (v.length > 0) fnName = v;
    } else if (property === "N") {
      // N:family;given;additional;prefix;suffix
      const parts = value.split(";");
      familyName = parts[0]?.trim() || null;
      givenName = parts[1]?.trim() || null;
    } else if (property === "EMAIL") {
      const addr = value.trim();
      if (addr.length > 0) emails.push(addr);
    } else if (property === "TEL") {
      phones.push(classifyPhone(parsed));
    } else if (property === "ADR") {
      // ADR:po-box;extended;street;city;state;postal-code;country
      const parts = value.split(";");
      city = city ?? (parts[3]?.trim() || null);
      state = state ?? (parts[4]?.trim() || null);
      country = country ?? (parts[6]?.trim() || null);
    } else if (property === "URL") {
      const v = value.trim();
      if (!v) continue;
      const kind = classifyUrl(v);
      if (kind === "instagram" && !instagramHandle) {
        instagramHandle = extractInstagramHandle(v);
      } else if (kind === "linkedin" && !linkedinUrl) {
        linkedinUrl = v;
      } else if (kind === "website" && !website) {
        website = v;
      }
    } else if (property === "X-SOCIALPROFILE") {
      // Apple Contacts encoding for Instagram + LinkedIn handles.
      const v = value.trim();
      const types = (params.get("TYPE") ?? []).map((t) => t.toLowerCase());
      if (types.some((t) => t === "instagram") && !instagramHandle) {
        instagramHandle = v.replace(/^@/, "") || null;
      } else if (types.some((t) => t === "linkedin") && !linkedinUrl) {
        linkedinUrl = v;
      }
    }
  }

  // Resolve displayName, with email-shaped fallback (mirrors PR #353).
  const composed = [givenName, familyName].filter(Boolean).join(" ").trim();
  const pickedName = fnName ?? (composed.length > 0 ? composed : null);
  const pickedEmail = emails.length > 0 ? emails[0] : null;
  const displayName = pickedName ?? pickedEmail;
  if (!displayName) return null;
  const primaryEmail =
    pickedEmail ?? (pickedName ? emailFromDisplayName(pickedName) : null);

  // Phone selection: prefer mobile, fall back to first phone for mobile;
  // pick a distinct work/office phone separately.
  const mobile =
    phones.find((p) => p.isMobile)?.value ?? phones[0]?.value ?? null;
  const office =
    phones.find((p) => p.isWork && p.value !== mobile)?.value ??
    phones.find((p) => p.value !== mobile)?.value ??
    null;

  return {
    displayName,
    primaryEmail,
    phoneMobile: mobile,
    phoneOffice: office,
    city,
    state,
    country,
    instagramHandle,
    linkedinUrl,
    website,
    source: "file_vcard",
  };
}

function parseVCard(text: string): ContactImportResult {
  const blocks = splitVcardBlocks(text);
  if (blocks.length === 0) {
    throw new ContactsFileParseError("No VCARD blocks found in file");
  }
  const candidates: ContactCandidate[] = [];
  const errors: string[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    try {
      const cand = parseSingleVcard(blocks[i]);
      if (cand) candidates.push(cand);
      else errors.push(`Card ${i + 1}: no usable name or email`);
    } catch (e) {
      errors.push(
        `Card ${i + 1}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  return { format: "vcard", candidates, errors };
}

// ──────────────────────────────────────────────────────────
// CSV parsers (Google + Outlook)
// ──────────────────────────────────────────────────────────

interface CsvRow {
  [column: string]: string;
}

function readCsv(text: string): CsvRow[] {
  return parseCsvSync(text, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    trim: true,
    bom: true, // Excel-exported CSVs carry a UTF-8 BOM.
  }) as CsvRow[];
}

function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function detectCsvDialect(headers: string[]): ContactImportFormat | null {
  const lower = new Set(headers.map((h) => h.trim().toLowerCase()));
  if (
    lower.has("given name") ||
    lower.has("e-mail 1 - value") ||
    lower.has("phone 1 - value")
  ) {
    return "google_csv";
  }
  if (
    lower.has("first name") &&
    (lower.has("e-mail address") ||
      lower.has("e-mail 2 address") ||
      lower.has("mobile phone"))
  ) {
    return "outlook_csv";
  }
  return null;
}

function parseGoogleCsvRow(row: CsvRow): ContactCandidate | null {
  const fullName = nonEmpty(row["Name"]);
  const given = nonEmpty(row["Given Name"]);
  const family = nonEmpty(row["Family Name"]);
  const composed = [given, family].filter(Boolean).join(" ").trim();
  const pickedName = fullName ?? (composed.length > 0 ? composed : null);

  // Google numbers email/phone columns 1..N. Walk a small fixed range
  // (1..4) is overkill for most contacts but matches what Google emits.
  let pickedEmail: string | null = null;
  for (let i = 1; i <= 4; i += 1) {
    const v = nonEmpty(row[`E-mail ${i} - Value`]);
    if (v) {
      pickedEmail = v;
      break;
    }
  }

  let phoneMobile: string | null = null;
  let phoneOffice: string | null = null;
  for (let i = 1; i <= 4; i += 1) {
    const type = (row[`Phone ${i} - Type`] ?? "").toLowerCase();
    const value = nonEmpty(row[`Phone ${i} - Value`]);
    if (!value) continue;
    if (!phoneMobile && (type.includes("mobile") || type.includes("cell"))) {
      phoneMobile = value;
    } else if (
      !phoneOffice &&
      (type.includes("work") ||
        type.includes("office") ||
        type.includes("business"))
    ) {
      phoneOffice = value;
    } else if (!phoneMobile) {
      phoneMobile = value;
    } else if (!phoneOffice && value !== phoneMobile) {
      phoneOffice = value;
    }
  }

  const city = nonEmpty(row["Address 1 - City"]);
  const state = nonEmpty(row["Address 1 - Region"]);
  const country = nonEmpty(row["Address 1 - Country"]);
  const website = nonEmpty(row["Website 1 - Value"]);

  const displayName = pickedName ?? pickedEmail;
  if (!displayName) return null;
  const primaryEmail =
    pickedEmail ?? (pickedName ? emailFromDisplayName(pickedName) : null);

  return {
    displayName,
    primaryEmail,
    phoneMobile,
    phoneOffice,
    city,
    state,
    country,
    instagramHandle: null,
    linkedinUrl: null,
    website,
    source: "file_google_csv",
  };
}

function parseOutlookCsvRow(row: CsvRow): ContactCandidate | null {
  const first = nonEmpty(row["First Name"]);
  const last = nonEmpty(row["Last Name"]);
  const middle = nonEmpty(row["Middle Name"]);
  const composed = [first, middle, last].filter(Boolean).join(" ").trim();
  const pickedName = composed.length > 0 ? composed : null;

  const pickedEmail =
    nonEmpty(row["E-mail Address"]) ??
    nonEmpty(row["E-mail 2 Address"]) ??
    nonEmpty(row["E-mail 3 Address"]) ??
    null;

  const phoneMobile = nonEmpty(row["Mobile Phone"]);
  const phoneOffice =
    nonEmpty(row["Business Phone"]) ??
    nonEmpty(row["Business Phone 2"]) ??
    nonEmpty(row["Home Phone"]) ??
    null;

  // Outlook splits address by Home / Business. Prefer Home (matches the
  // Microsoft Graph normalizer's choice from the abandoned PR #361.)
  const city = nonEmpty(row["Home City"]) ?? nonEmpty(row["Business City"]);
  const state =
    nonEmpty(row["Home State"]) ?? nonEmpty(row["Business State"]);
  const country =
    nonEmpty(row["Home Country"]) ??
    nonEmpty(row["Business Country/Region"]);
  const website =
    nonEmpty(row["Web Page"]) ?? nonEmpty(row["Business Web Page"]);

  const displayName = pickedName ?? pickedEmail;
  if (!displayName) return null;
  const primaryEmail =
    pickedEmail ?? (pickedName ? emailFromDisplayName(pickedName) : null);

  return {
    displayName,
    primaryEmail,
    phoneMobile,
    phoneOffice:
      phoneOffice && phoneOffice !== phoneMobile ? phoneOffice : null,
    city,
    state,
    country,
    instagramHandle: null,
    linkedinUrl: null,
    website,
    source: "file_outlook_csv",
  };
}

function parseCsv(text: string): ContactImportResult {
  const rows = readCsv(text);
  if (rows.length === 0) {
    throw new ContactsFileParseError("CSV has no data rows");
  }
  const headers = Object.keys(rows[0]);
  const dialect = detectCsvDialect(headers);
  if (!dialect) {
    throw new ContactsFileParseError(
      "Unrecognized CSV format. Expected Google Contacts CSV (Given Name / E-mail 1 - Value columns) or Outlook CSV (First Name / E-mail Address columns).",
    );
  }
  const parseRow =
    dialect === "google_csv" ? parseGoogleCsvRow : parseOutlookCsvRow;
  const candidates: ContactCandidate[] = [];
  const errors: string[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    try {
      const cand = parseRow(rows[i]);
      if (cand) candidates.push(cand);
      else errors.push(`Row ${i + 2}: no usable name or email`);
    } catch (e) {
      errors.push(
        `Row ${i + 2}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  return { format: dialect, candidates, errors };
}
