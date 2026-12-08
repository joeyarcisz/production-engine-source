import { parse as parseCsvSync } from "csv-parse/sync";
import { dollarsToCents, MoneyError } from "@/lib/money";

/**
 * Parse a producer-uploaded vendor or location spreadsheet into normalized
 * rows the apply layer can upsert.
 *
 * This is the file half of tenant onboarding. It is deliberately PURE: no
 * Prisma, no tenant context, no I/O. Everything that decides what a row means
 * (column matching, money conversion, idempotency key derivation) is
 * decided here and unit-tested without a database.
 *
 * WHAT A REAL CUSTOMER HAS ON HAND
 * A working producer keeps vendors in a spreadsheet whose header row says
 * "Vendor" or "Company" or "Name", not `vendor_company`. So headers are
 * matched by a synonym table over a normalized form (lowercased, punctuation
 * and spaces stripped), which means "Day Rate", "day_rate", "Daily Rate" and
 * "DAY RATE ($)" all land on the same field. Column ORDER does not matter and
 * unknown columns are ignored rather than rejected.
 *
 * MONEY
 * Spreadsheets hold DOLLARS. The database holds integer CENTS. The conversion
 * happens exactly once, here, via lib/money.ts `dollarsToCents` (which
 * quantizes on the decimal string, so 10.005 becomes 1001 rather than the
 * float-drift 1000). Nothing downstream re-multiplies.
 *
 * PARTIAL FAILURE
 * A row that cannot be understood does not abort the file. It is returned in
 * `rows` with `kind: "invalid"` and a reason addressed to the producer, so the
 * UI can print "row 14: Day rate is not a dollar amount" and the producer can
 * fix that one line and re-upload. Only file-level problems (empty, not a CSV,
 * no recognizable name column) throw.
 */

export class BulkImportParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BulkImportParseError";
  }
}

export type ImportKind = "vendors" | "locations" | "clients" | "gear";

export interface VendorImportRow {
  importKey: string;
  name: string;
  category: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
}

export interface LocationImportRow {
  importKey: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  region: string | null;
  description: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  notes: string | null;
  /** Integer cents, converted from the file's dollar column. Null = no rate. */
  dayRateCents: number | null;
}

export interface ClientImportRow {
  importKey: string;
  name: string;
  notes: string | null;
}

export interface GearImportRow {
  importKey: string;
  name: string;
  category: string | null;
  sku: string | null;
  description: string | null;
  ownerNotes: string | null;
  /** Null = the file had no quantity for this row. */
  quantity: number | null;
  /** Integer cents, converted from the file's dollar columns. */
  dailyRateCents: number | null;
  replacementValueCents: number | null;
}

/** A row that parsed cleanly, or one that did not and why. */
export type ParsedRow<T> =
  | { kind: "ok"; line: number; value: T }
  | { kind: "invalid"; line: number; name: string | null; reason: string };

export interface ParseOutcome<T> {
  rows: ParsedRow<T>[];
  /** Header labels that matched nothing. Surfaced so a producer can tell
   *  whether a column they cared about was silently ignored. */
  ignoredColumns: string[];
}

// ──────────────────────────────────────────────────────────
// Header matching
// ──────────────────────────────────────────────────────────

/** "Day Rate ($)" -> "dayrate". Punctuation and spacing carry no meaning. */
function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Synonyms per logical field, in the normalized form above. First match in
 * the file's header row wins, so a sheet with both "Name" and "Company"
 * resolves deterministically by this list's order, not by column position.
 */
const VENDOR_COLUMNS = {
  externalId: ["externalid", "vendorid", "id", "ref", "reference"],
  name: ["vendorname", "vendor", "company", "companyname", "businessname", "name", "supplier"],
  category: ["category", "type", "service", "servicetype", "servicelane", "lane", "discipline"],
  contactName: ["contactname", "contact", "primarycontact", "repname", "rep", "accountmanager"],
  email: ["email", "emailaddress", "contactemail", "primaryemail"],
  phone: ["phone", "phonenumber", "contactphone", "telephone", "tel", "mobile", "office"],
  notes: ["notes", "note", "comments", "comment", "description", "details"],
} as const;

const LOCATION_COLUMNS = {
  externalId: ["externalid", "locationid", "id", "ref", "reference"],
  name: ["locationname", "location", "name", "title", "venue", "property", "site"],
  address: ["address", "streetaddress", "street", "address1", "addressline1"],
  city: ["city", "town", "municipality"],
  state: ["state", "province", "region2", "st"],
  zip: ["zip", "zipcode", "postalcode", "postcode"],
  region: ["region", "market", "metro", "area"],
  description: ["description", "summary", "about"],
  contactName: ["contactname", "contact", "owner", "hostname", "host", "manager"],
  contactPhone: ["contactphone", "phone", "phonenumber", "telephone", "tel"],
  contactEmail: ["contactemail", "email", "emailaddress"],
  notes: ["notes", "note", "comments", "comment", "details"],
  dayRate: ["dayrate", "dailyrate", "rate", "dayratedollars", "locationfee", "fee", "price", "cost"],
} as const;

const CLIENT_COLUMNS = {
  externalId: ["externalid", "clientid", "customerid", "id", "ref", "reference"],
  name: ["clientname", "client", "customername", "customer", "company", "companyname", "businessname", "account", "accountname", "name"],
  notes: ["notes", "note", "comments", "comment", "description", "details"],
} as const;

const GEAR_COLUMNS = {
  sku: ["sku", "serial", "serialnumber", "assettag", "assetid", "itemid", "id", "ref", "reference"],
  name: ["itemname", "item", "gear", "equipment", "name", "product", "model", "title"],
  category: ["category", "type", "department", "dept", "group", "kind"],
  quantity: ["quantity", "qty", "count", "units", "owned", "onhand"],
  dailyRate: ["dailyrate", "dayrate", "rate", "rentalrate", "dayratedollars", "priceperday"],
  replacementValue: ["replacementvalue", "replacementcost", "replacement", "value", "insuredvalue", "purchaseprice", "cost"],
  description: ["description", "summary", "details", "specs"],
  ownerNotes: ["notes", "note", "ownernotes", "comments", "comment", "condition"],
} as const;

type ColumnSpec = Record<string, readonly string[]>;

/**
 * Resolve each logical field to the ACTUAL header string present in the file.
 * A header is claimed by at most one field (first field in spec order wins),
 * so "phone" cannot be both contactPhone and phone on the location sheet.
 */
function resolveColumns(
  headers: string[],
  spec: ColumnSpec,
): { map: Record<string, string | null>; ignored: string[] } {
  const byNormalized = new Map<string, string>();
  for (const header of headers) {
    const key = normalizeHeader(header);
    if (key.length > 0 && !byNormalized.has(key)) byNormalized.set(key, header);
  }
  const map: Record<string, string | null> = {};
  const claimed = new Set<string>();
  for (const [field, synonyms] of Object.entries(spec)) {
    let picked: string | null = null;
    for (const synonym of synonyms) {
      const actual = byNormalized.get(synonym);
      if (actual && !claimed.has(actual)) {
        picked = actual;
        claimed.add(actual);
        break;
      }
    }
    map[field] = picked;
  }
  const ignored = headers.filter(
    (header) => header.trim().length > 0 && !claimed.has(header),
  );
  return { map, ignored };
}

// ──────────────────────────────────────────────────────────
// Cell helpers
// ──────────────────────────────────────────────────────────

interface CsvRow {
  [column: string]: string;
}

function cell(row: CsvRow, header: string | null): string | null {
  if (!header) return null;
  const raw = row[header];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The idempotency key. An explicit id column wins when the producer has one
 * (exported from another system); otherwise the normalized name is the
 * natural key, because that is the only thing a hand-kept spreadsheet
 * reliably repeats across exports.
 *
 * Prefixed so an id-keyed row and a name-keyed row can never collide, and so
 * a stored key says which rule produced it.
 */
export function deriveImportKey(externalId: string | null, name: string): string {
  if (externalId) return `ext:${externalId}`;
  return `name:${name.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

function readCsv(text: string): CsvRow[] {
  return parseCsvSync(text, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true,
    bom: true, // Excel and Numbers both emit a UTF-8 BOM.
  }) as CsvRow[];
}

/** The second header the "no name column" message suggests, per list. */
const NAME_COLUMN_EXAMPLE: Record<string, string> = {
  vendor: "Company",
  location: "Location",
  client: "Client",
  gear: "Item",
};

/**
 * Shared file-level validation. Throws BulkImportParseError with copy the
 * route may hand straight to the producer.
 */
function readRows(
  text: string,
  spec: ColumnSpec,
  label: string,
): { rows: CsvRow[]; map: Record<string, string | null>; ignored: string[] } {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new BulkImportParseError("File is empty.");
  }
  // Without a comma csv-parse reads the whole file as one header row and
  // reports "no data rows", which is baffling for a file that was never a CSV
  // (a stray .txt, a PDF, pasted prose). But a one-column list of names IS a
  // valid CSV and a plausible thing for a producer to paste, so a missing
  // comma only condemns the file when its first line is not a name header
  // either.
  if (!trimmed.includes(",")) {
    const firstLine = normalizeHeader(trimmed.split(/\r?\n/, 1)[0] ?? "");
    const nameSynonyms = spec.name ?? [];
    if (!nameSynonyms.includes(firstLine)) {
      throw new BulkImportParseError(
        "This does not look like a CSV. Export your spreadsheet as CSV (comma-separated) and upload that.",
      );
    }
  }
  let rows: CsvRow[];
  try {
    rows = readCsv(text);
  } catch {
    throw new BulkImportParseError(
      "The CSV could not be read. Check for unclosed quotes, then re-export from your spreadsheet.",
    );
  }
  if (rows.length === 0) {
    throw new BulkImportParseError("The CSV has a header row but no data rows.");
  }
  const headers = Object.keys(rows[0]);
  const { map, ignored } = resolveColumns(headers, spec);
  if (!map.name) {
    throw new BulkImportParseError(
      `No ${label} name column found. Add a column headed "Name" (or "${NAME_COLUMN_EXAMPLE[label] ?? "Company"}") and upload again. Columns seen: ${headers
        .filter((h) => h.trim().length > 0)
        .join(", ")}.`,
    );
  }
  return { rows, map, ignored };
}

// ──────────────────────────────────────────────────────────
// Vendors
// ──────────────────────────────────────────────────────────

export function parseVendorCsv(text: string): ParseOutcome<VendorImportRow> {
  const { rows, map, ignored } = readRows(text, VENDOR_COLUMNS, "vendor");
  const parsed: ParsedRow<VendorImportRow>[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    // +2: one for the header row, one because humans count from 1. This is
    // the line number the producer sees in their spreadsheet.
    const line = i + 2;
    const row = rows[i];
    const name = cell(row, map.name);
    if (!name) {
      parsed.push({ kind: "invalid", line, name: null, reason: "No vendor name." });
      continue;
    }
    parsed.push({
      kind: "ok",
      line,
      value: {
        importKey: deriveImportKey(cell(row, map.externalId), name),
        name,
        category: cell(row, map.category),
        contactName: cell(row, map.contactName),
        email: cell(row, map.email),
        phone: cell(row, map.phone),
        notes: cell(row, map.notes),
      },
    });
  }
  return { rows: parsed, ignoredColumns: ignored };
}

// ──────────────────────────────────────────────────────────
// Locations
// ──────────────────────────────────────────────────────────

export function parseLocationCsv(text: string): ParseOutcome<LocationImportRow> {
  const { rows, map, ignored } = readRows(text, LOCATION_COLUMNS, "location");
  const parsed: ParsedRow<LocationImportRow>[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const line = i + 2;
    const row = rows[i];
    const name = cell(row, map.name);
    if (!name) {
      parsed.push({ kind: "invalid", line, name: null, reason: "No location name." });
      continue;
    }

    // The file's rate column is DOLLARS. This is the only place it is
    // converted, and a bad value fails THIS row rather than the file.
    let dayRateCents: number | null = null;
    const rawRate = cell(row, map.dayRate);
    if (rawRate) {
      try {
        dayRateCents = dollarsToCents(rawRate);
      } catch (e) {
        parsed.push({
          kind: "invalid",
          line,
          name,
          reason:
            e instanceof MoneyError
              ? `Day rate "${rawRate}" is not a dollar amount. Use a plain number like 1250 or 1250.00.`
              : `Day rate "${rawRate}" could not be read.`,
        });
        continue;
      }
      if (dayRateCents < 0) {
        parsed.push({
          kind: "invalid",
          line,
          name,
          reason: `Day rate "${rawRate}" is negative.`,
        });
        continue;
      }
    }

    parsed.push({
      kind: "ok",
      line,
      value: {
        importKey: deriveImportKey(cell(row, map.externalId), name),
        name,
        address: cell(row, map.address),
        city: cell(row, map.city),
        state: cell(row, map.state),
        zip: cell(row, map.zip),
        region: cell(row, map.region),
        description: cell(row, map.description),
        contactName: cell(row, map.contactName),
        contactPhone: cell(row, map.contactPhone),
        contactEmail: cell(row, map.contactEmail),
        notes: cell(row, map.notes),
        dayRateCents,
      },
    });
  }
  return { rows: parsed, ignoredColumns: ignored };
}

// ──────────────────────────────────────────────────────────
// Clients
// ──────────────────────────────────────────────────────────

export function parseClientCsv(text: string): ParseOutcome<ClientImportRow> {
  const { rows, map, ignored } = readRows(text, CLIENT_COLUMNS, "client");
  const parsed: ParsedRow<ClientImportRow>[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const line = i + 2;
    const row = rows[i];
    const name = cell(row, map.name);
    if (!name) {
      parsed.push({ kind: "invalid", line, name: null, reason: "No client name." });
      continue;
    }
    parsed.push({
      kind: "ok",
      line,
      value: {
        // Client has no importKey column: its name is already unique per
        // tenant, so the key is always the name and only collapses repeats
        // inside one file. An id column is accepted and ignored.
        importKey: deriveImportKey(null, name),
        name,
        notes: cell(row, map.notes),
      },
    });
  }
  return { rows: parsed, ignoredColumns: ignored };
}

// ──────────────────────────────────────────────────────────
// Gear
// ──────────────────────────────────────────────────────────

/** Dollars cell to integer cents, or a producer-facing reason it failed. */
function dollarsCell(
  raw: string | null,
  label: string,
): { cents: number | null } | { reason: string } {
  if (!raw) return { cents: null };
  let cents: number;
  try {
    cents = dollarsToCents(raw);
  } catch {
    return { reason: `${label} "${raw}" is not a dollar amount. Use a plain number like 250 or 250.00.` };
  }
  if (cents < 0) return { reason: `${label} "${raw}" is negative.` };
  return { cents };
}

export function parseGearCsv(text: string): ParseOutcome<GearImportRow> {
  const { rows, map, ignored } = readRows(text, GEAR_COLUMNS, "gear");
  const parsed: ParsedRow<GearImportRow>[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const line = i + 2;
    const row = rows[i];
    const name = cell(row, map.name);
    if (!name) {
      parsed.push({ kind: "invalid", line, name: null, reason: "No item name." });
      continue;
    }

    const rate = dollarsCell(cell(row, map.dailyRate), "Daily rate");
    if ("reason" in rate) {
      parsed.push({ kind: "invalid", line, name, reason: rate.reason });
      continue;
    }
    const replacement = dollarsCell(cell(row, map.replacementValue), "Replacement value");
    if ("reason" in replacement) {
      parsed.push({ kind: "invalid", line, name, reason: replacement.reason });
      continue;
    }

    let quantity: number | null = null;
    const rawQuantity = cell(row, map.quantity);
    if (rawQuantity) {
      const n = Number(rawQuantity.replace(/,/g, ""));
      if (!Number.isInteger(n) || n < 1) {
        parsed.push({
          kind: "invalid",
          line,
          name,
          reason: `Quantity "${rawQuantity}" is not a whole number of 1 or more.`,
        });
        continue;
      }
      quantity = n;
    }

    const sku = cell(row, map.sku);
    parsed.push({
      kind: "ok",
      line,
      value: {
        // GearItem has no importKey column. A SKU is unique per tenant, so it
        // is the key when the file has one; otherwise the name is.
        importKey: deriveImportKey(sku, name),
        name,
        category: cell(row, map.category),
        sku,
        description: cell(row, map.description),
        ownerNotes: cell(row, map.ownerNotes),
        quantity,
        dailyRateCents: rate.cents,
        replacementValueCents: replacement.cents,
      },
    });
  }
  return { rows: parsed, ignoredColumns: ignored };
}
