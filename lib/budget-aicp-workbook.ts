import ExcelJS from "exceljs";
import { burdenAmount, type BurdenProfileShape } from "@/lib/burden";
import { lineGrandTotalCents } from "@/lib/budget-utils";
import { AICP_CATEGORIES } from "@/lib/production-types";

/**
 * One AICP-layout workbook, built from a project budget. It is the single
 * shape behind the .xlsx download and "Open in Google Sheets" (Drive converts
 * this same file into a native Sheet), and it reads back through
 * parseBudgetImportFile: section rows are "A. NAME", data rows are
 * Description / Rate / Qty / Days / Total under a named header, and the
 * markups sit below "PRODUCTION TOTAL", where the parser stops. So an
 * exported sheet round-trips back into the same lines.
 */

export interface AicpWorkbookLine {
  id: string;
  category: string;
  description: string;
  unitRateCents: number;
  quantity: number | { toString(): string };
  days: number | { toString(): string };
  overtimeRateCents: number;
  overtimeHours: number | { toString(): string };
  markupBps: number;
  actualCents: number | null;
}

/** A ledger entry already tied to one budget line. */
export interface AicpLedgerActual {
  budgetLineItemId: string | null;
  actualCents: number;
}

export interface AicpWorkbookInput {
  projectName: string;
  clientName?: string | null;
  lines: AicpWorkbookLine[];
  ledger: AicpLedgerActual[];
  burden: BurdenProfileShape | null;
  contingencyBps: number;
  insuranceBps: number;
  productionFeeBps: number;
  /**
   * Contingency, insurance and production fee rows. The owner's numbers:
   * the sheets route passes false for anyone who is not a workspace
   * administrator, and the grand total is then the production total.
   * Defaults to true.
   */
  includeMarkups?: boolean;
}

/**
 * The actual to show for one line, in cents, or null when nothing is known.
 *
 * `typed` is what someone entered by hand on the line (BudgetLineItem.actualCents).
 * `ledger` is every ActualizationEntry amount linked to the line (wrapped DPR
 * hot costs, reconciliations), in cents. Typed wins, else the ledger sum.
 */
export function lineActualCents(
  typed: number | null,
  ledger: readonly number[],
): number | null {
  // A hand-entered actual is a deliberate override; otherwise the ledger.
  if (typed !== null) return typed;
  return ledger.length ? ledger.reduce((sum, cents) => sum + cents, 0) : null;
}

const MONEY = '"$"#,##0.00;[Red]-"$"#,##0.00';
const HEADERS = ["Description", "Rate", "Qty", "Days", "Total", "Fringe", "Actual", "Variance"];

export async function buildAicpWorkbook(input: AicpWorkbookInput): Promise<Buffer> {
  const ledgerByLine = new Map<string, number[]>();
  for (const entry of input.ledger) {
    if (!entry.budgetLineItemId) continue;
    const list = ledgerByLine.get(entry.budgetLineItemId) ?? [];
    list.push(entry.actualCents);
    ledgerByLine.set(entry.budgetLineItemId, list);
  }

  const book = new ExcelJS.Workbook();
  book.creator = "Production Engine";
  const sheet = book.addWorksheet("AICP Budget", {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [
    { width: 44 }, { width: 13 }, { width: 7 }, { width: 7 },
    { width: 15 }, { width: 13 }, { width: 15 }, { width: 15 },
  ];

  sheet.addRow([input.projectName]).font = { bold: true, size: 14 };
  sheet.addRow([input.clientName ? `Client: ${input.clientName}` : ""]);
  sheet.addRow([]);
  const head = sheet.addRow(HEADERS);
  head.font = { bold: true };
  head.border = { bottom: { style: "thin" } };

  const subtotalRows: number[] = [];

  for (const cat of AICP_CATEGORIES) {
    const lines = input.lines.filter((line) => line.category === cat.code);
    if (lines.length === 0) continue;
    const section = sheet.addRow([`${cat.code}. ${cat.name.toUpperCase()}`]);
    section.font = { bold: true };
    section.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEDED" } };

    const first = sheet.rowCount + 1;
    for (const line of lines) {
      const totalCents = lineGrandTotalCents(line);
      const fringeCents = burdenAmount(totalCents, input.burden, cat.code);
      const actual = lineActualCents(line.actualCents, ledgerByLine.get(line.id) ?? []);
      const row = sheet.addRow([
        line.description,
        line.unitRateCents / 100,
        Number(line.quantity),
        Number(line.days),
        totalCents / 100,
        fringeCents ? fringeCents / 100 : null,
        actual == null ? null : actual / 100,
        null,
      ]);
      const r = row.number;
      if (actual != null) row.getCell(8).value = { formula: `G${r}-E${r}-F${r}` };
    }
    const last = sheet.rowCount;
    const sub = sheet.addRow([
      `Subtotal ${cat.code}`, null, null, null,
      { formula: `SUM(E${first}:E${last})` },
      { formula: `SUM(F${first}:F${last})` },
      { formula: `SUM(G${first}:G${last})` },
      null,
    ]);
    sub.font = { bold: true };
    sub.border = { top: { style: "thin" } };
    subtotalRows.push(sub.number);
    sheet.addRow([]);
  }

  const sumOf = (col: string) =>
    subtotalRows.length ? subtotalRows.map((r) => `${col}${r}`).join("+") : "0";
  const base = sheet.addRow(["PRODUCTION TOTAL", null, null, null, { formula: sumOf("E") }, { formula: sumOf("F") }, { formula: sumOf("G") }]);
  base.font = { bold: true };
  const baseRow = base.number;
  const markups: [string, number][] = [
    ["Contingency", input.contingencyBps],
    ["Insurance", input.insuranceBps],
    ["Production Fee", input.productionFeeBps],
  ];
  const markupRows: number[] = [];
  for (const [label, bps] of markups) {
    if (!bps || input.includeMarkups === false) continue;
    const pct = bps / 100;
    const row = sheet.addRow([`${label} (${pct}%)`, null, null, null, { formula: `ROUND((E${baseRow}+F${baseRow})*${pct / 100},2)` }]);
    markupRows.push(row.number);
  }
  const grand = sheet.addRow([
    "GRAND TOTAL", null, null, null,
    { formula: [`E${baseRow}`, `F${baseRow}`, ...markupRows.map((r) => `E${r}`)].join("+") },
    null,
    { formula: `G${baseRow}` },
  ]);
  grand.font = { bold: true, size: 12 };
  grand.border = { top: { style: "double" } };

  for (const col of [2, 5, 6, 7, 8]) sheet.getColumn(col).numFmt = MONEY;

  return Buffer.from(await book.xlsx.writeBuffer());
}
