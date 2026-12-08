import ExcelJS from "exceljs";
import { parse as parseCsvSync } from "csv-parse/sync";
import {
  BUDGET_LINE_CATEGORY_CODES,
  type BudgetLineCategoryCode,
} from "@/lib/production-types";

/**
 * Excel / CSV budget importer (parse half).
 *
 * Parses a production budget spreadsheet (AICP-sectioned, e.g. "A. PRE-PRODUCTION"
 * with Description / Rate / Days / Total rows) into candidate BudgetLineItem
 * rows. This is the PARSE step only: it never writes. The API route returns
 * these rows as a preview; a human confirms (and can edit category/rate) before
 * the commit step inserts them. The preview/confirm split is deliberate: a
 * spreadsheet's column layout is uncontrolled, so we never silently write what
 * we guessed.
 *
 * Money discipline (see docs/money-and-dates.md): BudgetLineItem.rate is WHOLE
 * DOLLARS, not cents. We round to integer dollars and never multiply by 100.
 * The budget rollup computes a line as rate * quantity * days
 * (lib/budget-utils.ts), independent of rateType, so we guarantee every emitted
 * row's computed total equals the sheet's stated total: decompose to
 * rate * days when it reconciles, else store the total as a flat dollar amount
 * with quantity = days = 1.
 *
 * Category discipline: the source sheet's own A-I lettering is NOT trusted
 * (a sheet may label Equipment "D" while our canonical D is Travel). We map by
 * section NAME. Unmapped sections yield category "" and needsReview = true, so
 * the preview forces a human to assign an AICP code before commit (the commit
 * Zod schema rejects anything outside A-I / P, which would otherwise vanish
 * from the budget rollup).
 */

export const BUDGET_IMPORT_MAX_DOLLARS = 10_000_000;

export type ParsedRateType = "DAY" | "FLAT" | "HOUR" | "WEEKLY";

export interface ParsedBudgetRow {
  /** AICP code A-I, or "" when the section name could not be auto-mapped. */
  category: BudgetLineCategoryCode | "";
  /** Source section label, shown in the preview for context. */
  sectionLabel: string;
  description: string;
  /** Whole dollars. */
  rate: number;
  rateType: ParsedRateType;
  quantity: number;
  days: number;
  /** The total stated on the sheet (for display + the reconcile check). */
  sheetTotal: number;
  /** rate * quantity * days, i.e. what the budget will roll up. Always == sheetTotal. */
  computedTotal: number;
  reconciles: boolean;
  /** True when the row needs a human decision (unmapped category) before commit. */
  needsReview: boolean;
  warnings: string[];
}

export interface BudgetParseResult {
  rows: ParsedBudgetRow[];
  errors: string[];
  warnings: string[];
  detectedSheetTotal: number;
  detectedComputedTotal: number;
  sheetName: string | null;
}

const SECTION_RE = /^([A-Za-z])\.\s+(\S.*)$/; // "A. PRE-PRODUCTION"
const SUBSECTION_RE = /^[A-Za-z]\d+\.\s+(\S.*)$/; // "B1. Construction Labor"
// Numbered film-account cell (Movie Magic / Showbiz Budgeting): a 3-5 digit
// account number, an optional "-01" sub-account suffix, then an optional
// separator ("-", ":", ".") and the name. Matches both an account header
// ("2000 PRODUCTION STAFF", "2000 - Production Staff", "2000: Production
// Staff") and a sub-account line ("2001 Unit Production Manager",
// "2001-01 Unit Production Manager"); which one it is depends on whether the
// row carries its own rate/total (checked separately, not in the regex).
const ACCOUNT_NUM_RE = /^(\d{3,5})(?:-\d{1,2})?(?:\s*[-:.]\s*|\s+)(\S.*)$/;
const MONEY_RE = /-?\$?\s*([\d,]+(?:\.\d+)?)/;
const COLUMN_HEADER_FIRST_CELLS = new Set(["line item", "position", "item", "description"]);

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseMoney(v: string | number | null): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  const m = s.match(MONEY_RE);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function rateTypeFromString(v: string | number | null): ParsedRateType {
  const s = String(v ?? "").toLowerCase();
  if (s.includes("/wk") || s.includes("/week") || s.includes("weekly")) return "WEEKLY";
  if (s.includes("/hr") || s.includes("/hour")) return "HOUR";
  if (s.includes("/day")) return "DAY";
  return "DAY";
}

/**
 * Map a section NAME (not its letter) to an AICP code. Order matters: more
 * specific keywords first. Returns "" when nothing matches (forces review).
 */
export function mapSectionToAicp(name: string): BudgetLineCategoryCode | "" {
  const n = name.toUpperCase();
  const has = (...keys: string[]) => keys.some((k) => n.includes(k));
  if (has("PRE-PRO", "PREPRO", "PRE PRO", "PRE-PRODUCTION", "PREP", "WRAP")) return "A";
  if (has("CAST", "TALENT", "ACTOR", "PERFORMER")) return "C";
  if (has("TRANSPORT", "TRAVEL", "MILEAGE", "LODG", "HOTEL", "PER DIEM", "AIRFARE", "FLIGHT", "PICTURE VEHICLE", "PICTURE CAR")) return "D";
  if (has("EQUIPMENT", "RENTAL", "CAMERA PACKAGE", "GEAR", "GRIP & ELECTRIC")) return "G";
  if (has("LOCATION", "STUDIO", "FACILITY", "STAGE")) return "F";
  // AICP's Audio section (VO record, mix, music, sound design) is post work.
  // Film-account equivalents: raw stock/lab is "Film/Tape/Media", "Editorial"
  // (already caught by EDIT), and opticals/titles are all post-production.
  if (
    has(
      "POST",
      "EDIT",
      "COLOR",
      "FINISH",
      "SOUND MIX",
      "GRAPHIC",
      "VFX",
      "DELIVERABLE",
      "AUDIO",
      "MUSIC",
      "RAW STOCK",
      "FILM STOCK",
      "FILM/TAPE",
      "TAPE STOCK",
      "STOCK & LAB",
      "TITLE",
      "OPTICAL",
    ) ||
    // Whole word only: "LAB" inside "LABOR" is construction, not the lab.
    /\bLAB\b/.test(n)
  )
    return "H";
  // Film-account crew departments (Movie Magic / Showbiz numbered charts)
  // that hold only crew. Camera, Grip, Electric, Set Lighting and Sound
  // accounts hold both crew and equipment rentals, so a bare department
  // name decides nothing; their lines map on their own words instead.
  if (has("SHOOT CREW", "PRODUCTION CREW", "CREW", "PRODUCTION STAFF", "MAKEUP", "HAIR")) return "B";
  if (has("PROP", "WARDROBE", "ANIMAL", "SPECIALTY", "SET DRESS")) return "E";
  if (has("INSURANCE", "SAFETY", "COMPLIANCE", "PERMIT", "SUPPL", "CONTINGENCY", "MISC", "FEE", "GENERAL EXPENSE", "FRINGE")) return "I";
  if (has("CONSTRUCTION", "SET BUILD", "BUILD", "ART DEPT", "ART DIRECTION")) return "E";
  return "";
}

/**
 * Column positions named by a header row ("Description | Rate | Qty | Days |
 * Total | Actual"). Without one, the legacy layout applies: rate in column 2,
 * days in column 3, and the rightmost number is the line total. With one, a
 * sheet can carry Actual / Variance columns to the right of Total without
 * those being read as the estimate.
 */
export interface BudgetColumns {
  rate: number;
  qty: number | null;
  days: number;
  total: number | null;
}

const LEGACY_COLUMNS: BudgetColumns = { rate: 1, qty: null, days: 2, total: null };

export function columnsFromHeader(cells: (string | number | null)[]): BudgetColumns {
  const names = cells.map((c) => norm(String(c ?? "")));
  const find = (...keys: string[]) => {
    const i = names.findIndex((n) => keys.includes(n));
    return i > 0 ? i : null;
  };
  return {
    rate: find("rate", "unit rate") ?? LEGACY_COLUMNS.rate,
    qty: find("qty", "quantity", "no.", "#"),
    days: find("days", "day", "units") ?? LEGACY_COLUMNS.days,
    total: find("total", "estimate", "estimated", "bid", "est. total"),
  };
}

function buildRow(
  c0: string,
  cells: (string | number | null)[],
  curCode: BudgetLineCategoryCode | "",
  curLabel: string,
  sheetTotal: number,
  cols: BudgetColumns = LEGACY_COLUMNS,
): ParsedBudgetRow {
  const rateRaw = cells[cols.rate] ?? null;
  const daysRaw = cells[cols.days] ?? null;
  const rate0 = parseMoney(rateRaw);
  const days0 = parseMoney(daysRaw);
  const qty0 = cols.qty === null ? null : parseMoney(cells[cols.qty] ?? null);
  const warnings: string[] = [];

  let rate: number;
  let quantity = qty0 !== null && qty0 > 0 ? qty0 : 1;
  let days = 1;
  let rateType: ParsedRateType = "FLAT";

  if (rate0 !== null && days0 !== null && days0 > 0) {
    rate = Math.round(rate0);
    days = days0;
    rateType = rateTypeFromString(rateRaw);
  } else if (rate0 !== null) {
    rate = Math.round(rate0);
    days = 1;
    rateType = rateTypeFromString(rateRaw);
  } else {
    rate = Math.round(sheetTotal);
    quantity = 1;
    rateType = "FLAT";
  }

  let computedTotal = Math.round(rate * quantity * days);

  // Guarantee the budget rollup matches the sheet exactly: if the decomposed
  // rate*days does not reconcile to the stated total (messy rate cell, qty
  // column, sub-dollar rounding), store the total as a flat dollar amount.
  if (Math.abs(computedTotal - sheetTotal) >= 1) {
    rate = Math.round(sheetTotal);
    quantity = 1;
    days = 1;
    rateType = "FLAT";
    computedTotal = rate;
    if (rate0 !== null || days0 !== null) {
      warnings.push(`Stored as a flat $${rate.toLocaleString()} to match the sheet total exactly (rate/days did not reconcile).`);
    }
  }

  const needsReview = curCode === "";
  if (needsReview) {
    warnings.push(`Section "${curLabel}" could not be auto-mapped to an AICP category. Assign one before importing.`);
  }

  return {
    category: curCode,
    sectionLabel: curLabel,
    description: c0.slice(0, 500),
    rate,
    rateType,
    quantity,
    days,
    sheetTotal,
    computedTotal,
    reconciles: Math.abs(computedTotal - sheetTotal) < 1,
    needsReview,
    warnings,
  };
}

export function extractBudgetRows(
  grid: (string | number | null)[][],
  sheetName: string | null,
): BudgetParseResult {
  const rows: ParsedBudgetRow[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  let curCode: BudgetLineCategoryCode | "" = "";
  let curLabel = "";
  let seenSection = false;
  const subsectionNames = new Set<string>();
  // Account numbers and names of numbered (Movie Magic / Showbiz) account
  // headers seen so far, so a later "Total 2000" / "TOTAL PRODUCTION STAFF"
  // rollup row can be recognized and skipped the same way a lettered
  // SUBTOTAL row is.
  const numberedTotalNames = new Set<string>();
  let cols = LEGACY_COLUMNS;

  for (const raw of grid) {
    const cells = raw.map((c) => (c === null || c === undefined ? "" : c));
    const c0 = String(cells[0] ?? "").trim();
    if (!c0) continue;
    const upper = c0.toUpperCase();
    const endsWithTotal = upper.replace(/\s+$/, "").endsWith("TOTAL");

    // A numbered-account total row ("Total 2000", "TOTAL PRODUCTION STAFF")
    // is an account subtotal, not a grand total, even though "Total 2000"
    // alone would otherwise match the bare-TOTAL grand-total pattern below
    // (a number is exactly what that pattern looks for). Recognize it first,
    // keyed by an account number or name already seen as a numbered header.
    const acctTotalMatch = c0.match(/^TOTAL\s+(.+)$/i);
    if (acctTotalMatch && numberedTotalNames.has(norm(acctTotalMatch[1].trim()))) continue;
    if (/^TOTAL\s+ABOVE[-\s]THE[-\s]LINE\b/i.test(c0) || /^TOTAL\s+BELOW[-\s]THE[-\s]LINE\b/i.test(c0)) continue;

    // End-of-budget boundary. A grand-total row ("PRODUCTION TOTAL") or an
    // exclusions/out-of-scope section marks the end of importable line items.
    // Everything below it (exclusions, footnotes, prepared-by footer) is prose
    // that often carries stray numbers (years like "2026", "~6%", "10-hour")
    // which would otherwise inflate the last active category. Stop here.
    //
    // The bare-"TOTAL" pattern is intentionally narrow: it matches a grand-total
    // label (optionally "TOTAL BUDGET/COST/...") followed by only a number, NOT
    // a real line item that merely starts with the word "Total" (e.g. "Total
    // Station Rental"), which must keep importing.
    if (
      /\b(?:PRODUCTION|GRAND|PROJECT|BUDGET|OVERALL)\s+TOTAL\b/i.test(c0) ||
      /^TOTAL(?:\s+(?:BUDGET|COST|PRODUCTION|PROJECT|ALL|DUE))?[\s:$]*[\d,.]*$/.test(upper)
    )
      break;
    if (/^NOT\s+INCLUDED|\bEXCLUS|\bNOT\s+IN\s+SCOPE|\bOUT\s+OF\s+SCOPE/.test(upper)) break;

    // Top-level section header: "A. PRE-PRODUCTION" (not a subtotal/total row).
    const sec = c0.match(SECTION_RE);
    if (sec && !upper.includes("SUBTOTAL") && !endsWithTotal) {
      curLabel = sec[2].trim();
      curCode = mapSectionToAicp(curLabel);
      seenSection = true;
      continue;
    }
    // Sub-section header "B1. Construction Labor": record its name so the
    // matching rollup row below it is skipped (it would double-count).
    const sub = c0.match(SUBSECTION_RE);
    if (sub) {
      subsectionNames.add(norm(sub[1]));
      continue;
    }
    // Numbered film-account cell ("2000 PRODUCTION STAFF", "2001 Unit
    // Production Manager"). It is a section header only when the row
    // carries no rate/total of its own; otherwise it is a line item whose
    // description still needs the leading account number stripped, handled
    // below via `acct`.
    const acct = c0.match(ACCOUNT_NUM_RE);
    if (acct && !upper.includes("SUBTOTAL") && !endsWithTotal) {
      const restNums = cells
        .slice(1)
        .map((c) => parseMoney(c as string | number | null))
        .filter((n): n is number => n !== null);
      if (restNums.length === 0) {
        curLabel = acct[2].trim();
        curCode = mapSectionToAicp(curLabel);
        seenSection = true;
        numberedTotalNames.add(norm(acct[1]));
        numberedTotalNames.add(norm(curLabel));
        continue;
      }
    }
    // Column-header rows ("Line Item | Rate | Days | Total").
    if (COLUMN_HEADER_FIRST_CELLS.has(c0.toLowerCase())) {
      cols = columnsFromHeader(cells as (string | number | null)[]);
      continue;
    }
    // Section / sub-section total + subtotal rows (we sum line items ourselves).
    if (upper.includes("SUBTOTAL") || endsWithTotal) continue;
    // Sub-section rollup row whose label equals a recorded sub-section name.
    if (subsectionNames.has(norm(c0))) continue;

    const nums = cells
      .map((c) => parseMoney(c as string | number | null))
      .filter((n): n is number => n !== null);
    if (nums.length === 0) continue; // label / note row, no numbers
    if (!seenSection) continue; // title / preamble rows before the first section

    // A named Total column wins; otherwise the rightmost number is the total.
    const namedTotal = cols.total === null ? null : parseMoney(cells[cols.total] as string | number | null);
    const sheetTotal = namedTotal ?? nums[nums.length - 1];
    if (!Number.isFinite(sheetTotal) || sheetTotal < 0) {
      errors.push(`Skipped "${c0.slice(0, 60)}": total is not a valid non-negative number.`);
      continue;
    }
    if (sheetTotal > BUDGET_IMPORT_MAX_DOLLARS) {
      errors.push(`Skipped "${c0.slice(0, 60)}": total $${sheetTotal.toLocaleString()} exceeds the $${BUDGET_IMPORT_MAX_DOLLARS.toLocaleString()} ceiling.`);
      continue;
    }
    if (sheetTotal === 0) continue; // empty/uncomputed rollup placeholder

    // A numbered sub-account line ("2001 Unit Production Manager",
    // "2001-01 Unit Production Manager") carries its own rate/total, so it
    // fell through the header check above; strip the leading account
    // number so the description reads like a normal line item.
    const description = acct ? acct[2].trim() : c0;
    rows.push(buildRow(description, cells, curCode, curLabel, sheetTotal, cols));
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push(
      "No budget line items found. Expecting sections like 'A. PRE-PRODUCTION' followed by rows of Description / Rate / Days / Total.",
    );
  }

  return {
    rows,
    errors,
    warnings,
    detectedSheetTotal: rows.reduce((s, r) => s + r.sheetTotal, 0),
    detectedComputedTotal: rows.reduce((s, r) => s + r.computedTotal, 0),
    sheetName,
  };
}

function normalizeCell(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return normalizeCell(o.result); // formula cell
    if ("text" in o) return String(o.text); // hyperlink cell
    if ("richText" in o && Array.isArray(o.richText)) {
      return (o.richText as Array<{ text?: string }>).map((t) => t.text ?? "").join("");
    }
    return null;
  }
  return String(v);
}

async function xlsxToGrid(buf: Buffer): Promise<{ grid: (string | number | null)[][]; sheetName: string | null }> {
  const wb = new ExcelJS.Workbook();
  // exceljs accepts a Node Buffer for .load() at runtime; the cast bridges the
  // @types/node Buffer<ArrayBufferLike> vs exceljs's Buffer param type.
  await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const ws = wb.getWorksheet("Budget") ?? wb.worksheets[0];
  if (!ws) throw new Error("The workbook has no worksheets.");
  const grid: (string | number | null)[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as unknown[]; // 1-indexed; values[0] is empty
    const cells: (string | number | null)[] = [];
    for (let i = 1; i < values.length; i++) cells.push(normalizeCell(values[i]));
    grid.push(cells);
  });
  return { grid, sheetName: ws.name };
}

function csvToGrid(text: string): (string | number | null)[][] {
  const records = parseCsvSync(text, {
    skip_empty_lines: false,
    relax_column_count: true,
    relax_quotes: true,
    trim: true,
  }) as string[][];
  return records.map((r) => r.map((c) => (c === "" ? null : c)));
}

export interface ParseBudgetFileOptions {
  /** Force CSV parsing. When false, .xlsx (binary) parsing is used. */
  isCsv: boolean;
}

export async function parseBudgetFile(
  buf: Buffer,
  opts: ParseBudgetFileOptions,
): Promise<BudgetParseResult> {
  if (opts.isCsv) {
    return extractBudgetRows(csvToGrid(buf.toString("utf8")), null);
  }
  const { grid, sheetName } = await xlsxToGrid(buf);
  return extractBudgetRows(grid, sheetName);
}

/** Codes the commit step accepts. Re-exported for the route's Zod schema. */
export const IMPORTABLE_CATEGORY_CODES = BUDGET_LINE_CATEGORY_CODES;
