/**
 * Import from a Google Sheet: the admin picks a spreadsheet and a tab, maps
 * its columns to fields, sees a dry run with a reason on every row that will
 * not land, and then commits.
 *
 * The writes are the existing importers', not new ones:
 *   vendors, clients  lib/bulk-import-file.ts parse + lib/bulk-import-apply.ts
 *                     (idempotent on importKey, the CSV import's dedupe)
 *   contacts          lib/contacts-dedup.ts upsertPersonFromCandidate
 *                     (email > phone > name, curated fields never overwritten)
 *   budget lines      lib/budget-import-commit.ts, the Excel import's commit
 *   crew              the one target with no importer before this: a row whose
 *                     email or name already names a crew member is skipped,
 *                     the rest are created with the fields POST /api/people/crew
 *                     writes.
 *
 * The mapped columns are turned into a CSV with the importer's own header
 * names, so vendors and clients go through the exact parser a CSV upload does.
 */
import { RateType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { dollarsToCents, MoneyError } from "@/lib/money";
import {
  BulkImportParseError,
  deriveImportKey,
  parseClientCsv,
  parseVendorCsv,
  type ParseOutcome,
} from "@/lib/bulk-import-file";
import { applyClientImport, applyVendorImport } from "@/lib/bulk-import-apply";
import {
  normalizeEmail,
  normalizeName,
  normalizePhone,
  upsertPersonFromCandidate,
  type ContactCandidate,
} from "@/lib/contacts-dedup";
import { mapSectionToAicp, BUDGET_IMPORT_MAX_DOLLARS } from "@/lib/budget-import-file";
import {
  commitBudgetImportRows,
  type BudgetImportCommitRow,
} from "@/lib/budget-import-commit";
import { authorizedSpreadsheetMetadata, GoogleSheetsError } from "@/lib/google-sheets";
import { getSpreadsheet, quoteTitle, readValues } from "@/lib/google-sheets-api";

export const IMPORT_TARGETS = ["contacts", "crew", "vendors", "clients", "budget_lines"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

export const MAX_IMPORT_ROWS = 2_000;
export const MAX_BUDGET_IMPORT_ROWS = 500;
export const PREVIEW_ROWS = 10;

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
  /** Normalized header names that suggest this field. */
  synonyms: readonly string[];
}

export const IMPORT_FIELDS: Record<ImportTarget, readonly ImportField[]> = {
  contacts: [
    { key: "name", label: "Name", required: true, synonyms: ["name", "fullname", "displayname", "contact", "contactname"] },
    { key: "email", label: "Email", synonyms: ["email", "emailaddress", "primaryemail"] },
    { key: "phone", label: "Phone", synonyms: ["phone", "mobile", "cell", "phonenumber", "mobilephone"] },
    { key: "city", label: "City", synonyms: ["city", "town"] },
    { key: "state", label: "State", synonyms: ["state", "province", "region"] },
    { key: "website", label: "Website", synonyms: ["website", "url", "site"] },
  ],
  crew: [
    { key: "name", label: "Name", required: true, synonyms: ["name", "fullname", "crewmember", "crew"] },
    { key: "role", label: "Role", required: true, synonyms: ["role", "position", "title", "job", "department"] },
    { key: "email", label: "Email", synonyms: ["email", "emailaddress"] },
    { key: "phone", label: "Phone", synonyms: ["phone", "mobile", "cell", "phonenumber"] },
    { key: "dayRate", label: "Day rate ($)", synonyms: ["dayrate", "rate", "dailyrate"] },
    { key: "kitFee", label: "Kit fee ($)", synonyms: ["kitfee", "kit", "kitrental"] },
    { key: "city", label: "City", synonyms: ["city", "town"] },
    { key: "state", label: "State", synonyms: ["state", "province"] },
    { key: "notes", label: "Notes", synonyms: ["notes", "note", "comments"] },
  ],
  vendors: [
    { key: "name", label: "Vendor", required: true, synonyms: ["vendor", "vendorname", "company", "companyname", "name", "supplier"] },
    { key: "category", label: "Category", synonyms: ["category", "type", "service"] },
    { key: "contactName", label: "Contact name", synonyms: ["contactname", "contact", "rep"] },
    { key: "email", label: "Email", synonyms: ["email", "emailaddress"] },
    { key: "phone", label: "Phone", synonyms: ["phone", "phonenumber", "telephone"] },
    { key: "notes", label: "Notes", synonyms: ["notes", "note", "comments"] },
    { key: "externalId", label: "Your vendor id", synonyms: ["externalid", "vendorid", "id"] },
  ],
  clients: [
    { key: "name", label: "Client", required: true, synonyms: ["client", "clientname", "customer", "company", "name", "account"] },
    { key: "notes", label: "Notes", synonyms: ["notes", "note", "comments"] },
  ],
  budget_lines: [
    { key: "category", label: "Category (AICP letter or section name)", required: true, synonyms: ["category", "section", "aicp", "account"] },
    { key: "description", label: "Description", required: true, synonyms: ["description", "lineitem", "item", "position", "name"] },
    { key: "rate", label: "Rate ($)", required: true, synonyms: ["rate", "unitrate", "amount", "cost"] },
    { key: "quantity", label: "Quantity", synonyms: ["qty", "quantity", "count"] },
    { key: "days", label: "Days", synonyms: ["days", "day", "units"] },
    { key: "rateType", label: "Rate type", synonyms: ["ratetype", "unit", "per"] },
  ],
};

/** Target field key -> zero-based column index in the tab. */
export type ColumnMapping = Record<string, number | null | undefined>;

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isImportTarget(value: unknown): value is ImportTarget {
  return typeof value === "string" && (IMPORT_TARGETS as readonly string[]).includes(value);
}

/** First-guess mapping from the header row. A column is used at most once. */
export function suggestMapping(target: ImportTarget, headers: readonly string[]): ColumnMapping {
  const normalized = headers.map(normalizeHeader);
  const claimed = new Set<number>();
  const mapping: ColumnMapping = {};
  for (const field of IMPORT_FIELDS[target]) {
    let picked: number | null = null;
    for (const synonym of field.synonyms) {
      const index = normalized.findIndex((h, i) => h === synonym && !claimed.has(i));
      if (index >= 0) {
        picked = index;
        break;
      }
    }
    if (picked !== null) claimed.add(picked);
    mapping[field.key] = picked;
  }
  return mapping;
}

/** Missing required fields, as labels the card can print. */
export function missingRequiredFields(target: ImportTarget, mapping: ColumnMapping): string[] {
  return IMPORT_FIELDS[target]
    .filter((field) => field.required && typeof mapping[field.key] !== "number")
    .map((field) => field.label);
}

export function isBlankRow(row: readonly string[]): boolean {
  return !row.some((cell) => cell.trim().length > 0);
}

function cellAt(row: readonly string[], index: number | null | undefined): string | null {
  if (typeof index !== "number" || index < 0) return null;
  const value = (row[index] ?? "").trim();
  return value.length ? value : null;
}

// ─── Reading the sheet ───────────────────────────────────────────────────────

export interface SheetGrid {
  spreadsheetTitle: string;
  tabs: string[];
  tab: string;
  headers: string[];
  rows: string[][];
}

/** The chosen tab (or the first) as a header row and data rows. */
export async function readSheetGrid(
  accessToken: string,
  spreadsheetId: string,
  tab: string | null,
  maxRows = MAX_IMPORT_ROWS,
): Promise<SheetGrid> {
  await authorizedSpreadsheetMetadata(accessToken, spreadsheetId);
  const sheet = await getSpreadsheet(accessToken, spreadsheetId);
  const tabs = sheet.tabs.map((t) => t.title);
  if (tabs.length === 0) throw new GoogleSheetsError("That spreadsheet has no tabs.", 400);
  const chosen = tab && tabs.includes(tab) ? tab : tabs[0];
  if (tab && !tabs.includes(tab)) {
    throw new GoogleSheetsError(`There is no tab named "${tab}" in that spreadsheet.`, 400);
  }
  const values = await readValues(accessToken, spreadsheetId, `${quoteTitle(chosen)}!A1:AZ${maxRows + 1}`);
  const [headerRow = [], ...rest] = values;
  // Trailing blank rows are dropped; blank rows in the middle stay so every
  // row keeps its sheet row number (the planners skip them).
  const rows = [...rest];
  while (rows.length && isBlankRow(rows[rows.length - 1])) rows.pop();
  return { spreadsheetTitle: sheet.title, tabs, tab: chosen, headers: headerRow.map((h) => h.trim()), rows };
}

// ─── Dry run ─────────────────────────────────────────────────────────────────

export type RowPlan =
  | { line: number; status: "ready"; label: string }
  | { line: number; status: "invalid"; label: string | null; reason: string }
  | { line: number; status: "duplicate"; label: string; reason: string };

export interface ImportPlan {
  target: ImportTarget;
  rows: RowPlan[];
  ready: number;
  invalid: number;
  duplicate: number;
}

function planOf(target: ImportTarget, rows: RowPlan[]): ImportPlan {
  return {
    target,
    rows,
    ready: rows.filter((r) => r.status === "ready").length,
    invalid: rows.filter((r) => r.status === "invalid").length,
    duplicate: rows.filter((r) => r.status === "duplicate").length,
  };
}

function csvCell(value: string | null): string {
  const v = value ?? "";
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** The mapped columns as a CSV with the bulk importer's own header names. */
export function mappedCsv(
  headerByField: Record<string, string>,
  mapping: ColumnMapping,
  rows: readonly string[][],
): string {
  const fields = Object.keys(headerByField).filter((key) => typeof mapping[key] === "number");
  const lines = [fields.map((key) => headerByField[key]).join(",")];
  for (const row of rows) lines.push(fields.map((key) => csvCell(cellAt(row, mapping[key]))).join(","));
  return lines.join("\n");
}

const VENDOR_HEADERS = { externalId: "External Id", name: "Vendor Name", category: "Category", contactName: "Contact Name", email: "Email", phone: "Phone", notes: "Notes" };
const CLIENT_HEADERS = { name: "Client Name", notes: "Notes" };

/** Sheet row numbers: the header is row 1, so data row i is row i + 2. */
function bulkPlan<T extends { importKey: string; name: string }>(
  target: ImportTarget,
  outcome: ParseOutcome<T>,
): ImportPlan {
  const seen = new Set<string>();
  const rows: RowPlan[] = [];
  for (const row of outcome.rows) {
    if (row.kind === "invalid") {
      rows.push({ line: row.line, status: "invalid", label: row.name, reason: row.reason });
      continue;
    }
    if (seen.has(row.value.importKey)) {
      rows.push({ line: row.line, status: "duplicate", label: row.value.name, reason: "Same name as an earlier row in this sheet." });
      continue;
    }
    seen.add(row.value.importKey);
    rows.push({ line: row.line, status: "ready", label: row.value.name });
  }
  return planOf(target, rows);
}

function asSheetsError<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof BulkImportParseError) throw new GoogleSheetsError(error.message, 400);
    throw error;
  }
}

function parseVendorOutcome(mapping: ColumnMapping, rows: readonly string[][]) {
  return asSheetsError(() => parseVendorCsv(mappedCsv(VENDOR_HEADERS, mapping, rows)));
}

function parseClientOutcome(mapping: ColumnMapping, rows: readonly string[][]) {
  return asSheetsError(() => parseClientCsv(mappedCsv(CLIENT_HEADERS, mapping, rows)));
}

function parseBulk(target: "vendors" | "clients", mapping: ColumnMapping, rows: readonly string[][]) {
  return target === "vendors" ? parseVendorOutcome(mapping, rows) : parseClientOutcome(mapping, rows);
}

function contactCandidates(mapping: ColumnMapping, rows: readonly string[][]) {
  const plans: RowPlan[] = [];
  const candidates: ContactCandidate[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    if (isBlankRow(row)) return;
    const name = cellAt(row, mapping.name);
    if (!name) {
      plans.push({ line, status: "invalid", label: null, reason: "No name." });
      return;
    }
    const rawEmail = cellAt(row, mapping.email);
    const email = normalizeEmail(rawEmail);
    if (rawEmail && !email) {
      plans.push({ line, status: "invalid", label: name, reason: `"${rawEmail}" is not an email address.` });
      return;
    }
    const phone = cellAt(row, mapping.phone);
    const key = email ?? (normalizePhone(phone) ? `p:${normalizePhone(phone)}` : `n:${normalizeName(name)}`);
    if (seen.has(key)) {
      plans.push({ line, status: "duplicate", label: name, reason: "Same person as an earlier row in this sheet." });
      return;
    }
    seen.add(key);
    plans.push({ line, status: "ready", label: name });
    candidates.push({
      displayName: name,
      primaryEmail: email,
      phoneMobile: phone,
      city: cellAt(row, mapping.city),
      state: cellAt(row, mapping.state),
      website: cellAt(row, mapping.website),
      source: "google_sheets",
    });
  });
  return { plan: planOf("contacts", plans), candidates };
}

function dollarsField(raw: string | null, label: string): { cents: number | null } | { error: string } {
  if (!raw) return { cents: null };
  const cleaned = raw.replace(/[$,\s]/g, "");
  let cents: number;
  try {
    cents = dollarsToCents(cleaned);
  } catch (error) {
    if (error instanceof MoneyError) return { error: `${label} "${raw}" is not a dollar amount.` };
    throw error;
  }
  return cents < 0 ? { error: `${label} cannot be negative.` } : { cents };
}

interface CrewCandidate {
  name: string;
  role: string;
  email: string | null;
  phone: string | null;
  dayRateCents: number | null;
  kitFeeCents: number | null;
  city: string | null;
  state: string | null;
  notes: string | null;
}

async function crewCandidates(mapping: ColumnMapping, rows: readonly string[][]) {
  const existing = await prisma.crewMember.findMany({
    where: { deletedAt: null },
    select: { name: true, email: true },
  });
  const knownEmails = new Set(existing.map((m) => normalizeEmail(m.email)).filter(Boolean) as string[]);
  const knownNames = new Set(existing.map((m) => normalizeName(m.name)));
  const plans: RowPlan[] = [];
  const candidates: CrewCandidate[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    if (isBlankRow(row)) return;
    const name = cellAt(row, mapping.name);
    const role = cellAt(row, mapping.role);
    if (!name) return void plans.push({ line, status: "invalid", label: null, reason: "No name." });
    if (!role) return void plans.push({ line, status: "invalid", label: name, reason: "No role." });
    const rawEmail = cellAt(row, mapping.email);
    const email = normalizeEmail(rawEmail);
    if (rawEmail && !email) {
      return void plans.push({ line, status: "invalid", label: name, reason: `"${rawEmail}" is not an email address.` });
    }
    const dayRate = dollarsField(cellAt(row, mapping.dayRate), "Day rate");
    if ("error" in dayRate) return void plans.push({ line, status: "invalid", label: name, reason: dayRate.error });
    const kitFee = dollarsField(cellAt(row, mapping.kitFee), "Kit fee");
    if ("error" in kitFee) return void plans.push({ line, status: "invalid", label: name, reason: kitFee.error });
    const nameKey = normalizeName(name);
    if ((email && knownEmails.has(email)) || knownNames.has(nameKey)) {
      return void plans.push({ line, status: "duplicate", label: name, reason: "Already in Crew. Existing records are left as they are." });
    }
    const key = email ?? nameKey;
    if (seen.has(key)) {
      return void plans.push({ line, status: "duplicate", label: name, reason: "Same person as an earlier row in this sheet." });
    }
    seen.add(key);
    plans.push({ line, status: "ready", label: name });
    candidates.push({
      name,
      role,
      email,
      phone: cellAt(row, mapping.phone),
      dayRateCents: dayRate.cents,
      kitFeeCents: kitFee.cents,
      city: cellAt(row, mapping.city),
      state: cellAt(row, mapping.state),
      notes: cellAt(row, mapping.notes),
    });
  });
  return { plan: planOf("crew", plans), candidates };
}

const AICP_CODES = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const;

function rateTypeOf(raw: string | null): RateType {
  const v = (raw ?? "").toLowerCase();
  if (/hour|hr/.test(v)) return RateType.HOUR;
  if (/week|wk/.test(v)) return RateType.WEEKLY;
  if (/flat|fixed|allow/.test(v)) return RateType.FLAT;
  return RateType.DAY;
}

function numberCell(raw: string | null, fallback: number): number | null {
  if (!raw) return fallback;
  const n = Number(raw.replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** Budget rows checked against the same bounds as the Excel import's commit schema. */
export function budgetCandidates(mapping: ColumnMapping, rows: readonly string[][]) {
  const plans: RowPlan[] = [];
  const candidates: BudgetImportCommitRow[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    if (isBlankRow(row)) return;
    const description = cellAt(row, mapping.description);
    const rawCategory = cellAt(row, mapping.category) ?? "";
    const letter = rawCategory.trim().toUpperCase();
    const category =
      (AICP_CODES as readonly string[]).includes(letter)
        ? (letter as BudgetImportCommitRow["category"])
        : (mapSectionToAicp(rawCategory) as string);
    if (!description) return void plans.push({ line, status: "invalid", label: null, reason: "No description." });
    if (!(AICP_CODES as readonly string[]).includes(category)) {
      return void plans.push({ line, status: "invalid", label: description, reason: `"${rawCategory || "(blank)"}" is not an AICP category. Use a letter A to I or a section name.` });
    }
    const rawRate = cellAt(row, mapping.rate);
    const rate = rawRate ? Number(rawRate.replace(/[$,\s]/g, "")) : NaN;
    if (!Number.isFinite(rate) || rate < 0) {
      return void plans.push({ line, status: "invalid", label: description, reason: `Rate "${rawRate ?? ""}" is not a dollar amount.` });
    }
    if (rate > BUDGET_IMPORT_MAX_DOLLARS) {
      return void plans.push({ line, status: "invalid", label: description, reason: `Rate cannot exceed $${BUDGET_IMPORT_MAX_DOLLARS.toLocaleString()}.` });
    }
    const quantity = numberCell(cellAt(row, mapping.quantity), 1);
    const days = numberCell(cellAt(row, mapping.days), 1);
    if (quantity === null || quantity < 0 || quantity > 9_999) {
      return void plans.push({ line, status: "invalid", label: description, reason: "Quantity must be a number from 0 to 9,999." });
    }
    if (days === null || days < 0 || days > 365) {
      return void plans.push({ line, status: "invalid", label: description, reason: "Days must be a number from 0 to 365." });
    }
    plans.push({ line, status: "ready", label: description });
    candidates.push({
      category: category as BudgetImportCommitRow["category"],
      description: description.slice(0, 500),
      rate: Math.round(rate),
      rateType: rateTypeOf(cellAt(row, mapping.rateType)),
      quantity,
      days,
    });
  });
  return { plan: planOf("budget_lines", plans), candidates };
}

/** The dry run: what would happen to every row, writing nothing. */
export async function planImport(
  target: ImportTarget,
  mapping: ColumnMapping,
  rows: readonly string[][],
): Promise<ImportPlan> {
  const missing = missingRequiredFields(target, mapping);
  if (missing.length) {
    throw new GoogleSheetsError(`Choose a column for ${missing.join(", ")}.`, 400);
  }
  if (target === "vendors" || target === "clients") return bulkPlan(target, parseBulk(target, mapping, rows));
  if (target === "contacts") return contactCandidates(mapping, rows).plan;
  if (target === "crew") return (await crewCandidates(mapping, rows)).plan;
  return budgetCandidates(mapping, rows).plan;
}

export interface ImportCommitResult {
  target: ImportTarget;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  plan: ImportPlan;
}

/** Commit: the dry run again, then the importer for the ready rows. */
export async function commitImport(
  target: ImportTarget,
  mapping: ColumnMapping,
  rows: readonly string[][],
  options: { projectId?: string | null } = {},
): Promise<ImportCommitResult> {
  const missing = missingRequiredFields(target, mapping);
  if (missing.length) throw new GoogleSheetsError(`Choose a column for ${missing.join(", ")}.`, 400);
  const base = { target, created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };

  if (target === "vendors" || target === "clients") {
    // The whole parse goes to the apply layer, invalid rows included, exactly
    // as the CSV route hands it over: that layer does its own dedupe.
    const summary =
      target === "vendors"
        ? await applyVendorImport(parseVendorOutcome(mapping, rows).rows)
        : await applyClientImport(parseClientOutcome(mapping, rows).rows);
    const plan = bulkPlan(target, parseBulk(target, mapping, rows));
    return { ...base, plan, created: summary.created, updated: summary.updated, skipped: summary.invalid + summary.duplicate, failed: summary.failed };
  }

  if (target === "contacts") {
    const { plan, candidates } = contactCandidates(mapping, rows);
    const { tenantId } = requireTenant();
    const result = { ...base, plan, skipped: plan.invalid + plan.duplicate };
    for (const candidate of candidates) {
      try {
        const upsert = await upsertPersonFromCandidate(prisma, tenantId, candidate);
        if (upsert.outcome === "created") result.created += 1;
        else if (upsert.outcome === "filled") result.updated += 1;
        else result.unchanged += 1;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  }

  if (target === "crew") {
    const { plan, candidates } = await crewCandidates(mapping, rows);
    const { tenantId } = requireTenant();
    const result = { ...base, plan, skipped: plan.invalid + plan.duplicate };
    for (const c of candidates) {
      try {
        await prisma.crewMember.create({
          data: { tenantId, name: c.name, role: c.role, email: c.email, phone: c.phone, dayRateCents: c.dayRateCents, kitFeeCents: c.kitFeeCents, city: c.city, state: c.state, notes: c.notes },
        });
        result.created += 1;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  }

  if (!options.projectId) throw new GoogleSheetsError("Choose the project these budget lines belong to.", 400);
  const { plan, candidates } = budgetCandidates(mapping, rows);
  if (candidates.length === 0) throw new GoogleSheetsError("No rows are ready to import.", 400);
  if (candidates.length > MAX_BUDGET_IMPORT_ROWS) {
    throw new GoogleSheetsError(`Too many budget lines (${candidates.length}). Import up to ${MAX_BUDGET_IMPORT_ROWS} at a time.`, 400);
  }
  const outcome = await commitBudgetImportRows(options.projectId, "append", candidates);
  if (outcome.status === "project_not_found") throw new GoogleSheetsError("Project not found.", 404);
  if (outcome.status === "baseline_locked") {
    throw new GoogleSheetsError("This project's accepted budget is locked. Approve a revised estimate before importing.", 409);
  }
  return { ...base, plan, created: outcome.created, skipped: plan.invalid, failed: outcome.expected - outcome.created };
}

/** Exposed for tests: the key a vendor or client row dedupes on. */
export const importKeyFor = deriveImportKey;
