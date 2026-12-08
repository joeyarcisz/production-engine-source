import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildAicpWorkbook, lineActualCents, type AicpWorkbookLine } from "../../lib/budget-aicp-workbook";
import { extractBudgetRows, parseBudgetFile } from "../../lib/budget-import-file";
import { isDriveFileId } from "../../lib/google-sheets";

function line(partial: Partial<AicpWorkbookLine> & Pick<AicpWorkbookLine, "id" | "category" | "description">): AicpWorkbookLine {
  return {
    unitRateCents: 0,
    quantity: 1,
    days: 1,
    overtimeRateCents: 0,
    overtimeHours: 0,
    markupBps: 0,
    actualCents: null,
    ...partial,
  };
}

const LINES = [
  line({ id: "a1", category: "A", description: "Producer prep", unitRateCents: 90_000, days: 3 }),
  line({ id: "b1", category: "B", description: "Gaffer", unitRateCents: 85_000, quantity: 2, days: 2, actualCents: 360_000 }),
  line({ id: "g1", category: "G", description: "Camera package", unitRateCents: 250_000, days: 2 }),
];

async function exported() {
  return buildAicpWorkbook({
    projectName: "Spring Spot",
    clientName: "Acme",
    lines: LINES,
    ledger: [],
    burden: { enabled: true, payrollFringePercent: 20, workersCompPercent: 0, healthWelfarePercent: 0 },
    contingencyBps: 1000,
    insuranceBps: 0,
    productionFeeBps: 0,
  });
}

test("an exported AICP workbook imports back as the same lines", async () => {
  const result = await parseBudgetFile(await exported(), { isCsv: false });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.rows.map((r) => [r.category, r.description, r.rate, r.quantity, r.days, r.sheetTotal, r.reconciles]),
    [
      ["A", "Producer prep", 900, 1, 3, 2700, true],
      ["B", "Gaffer", 850, 2, 2, 3400, true],
      ["G", "Camera package", 2500, 1, 2, 5000, true],
    ],
  );
});

test("the export carries fringe on labor, the actual, and markups below the production total", async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await exported()) as unknown as Parameters<typeof book.xlsx.load>[0]);
  const sheet = book.worksheets[0];
  const labels: string[] = [];
  const rowOf = new Map<string, number>();
  sheet.eachRow((row) => {
    const label = String(row.getCell(1).value ?? "");
    labels.push(label);
    rowOf.set(label, row.number);
  });
  const gaffer = sheet.getRow(rowOf.get("Gaffer")!);
  assert.equal(gaffer.getCell(6).value, 680); // 20% fringe on $3,400
  assert.equal(gaffer.getCell(7).value, 3600);
  assert.ok(labels.indexOf("Contingency (10%)") > labels.indexOf("PRODUCTION TOTAL"));
  assert.ok(labels.includes("GRAND TOTAL"));
});

test("a named Total column wins over Actual and Variance to its right", () => {
  const result = extractBudgetRows(
    [
      ["B. SHOOTING CREW"],
      ["Description", "Rate", "Days", "Total", "Actual", "Variance"],
      ["Key grip", 700, 2, 1400, 1550, 150],
    ],
    null,
  );
  assert.equal(result.rows[0].sheetTotal, 1400);
  assert.equal(result.rows[0].reconciles, true);
});

test("a sheet with no header row keeps the legacy rightmost-total reading", () => {
  const result = extractBudgetRows([["G. EQUIPMENT"], ["Lighting package", 1200, 3, 3600]], null);
  assert.equal(result.rows[0].sheetTotal, 3600);
  assert.equal(result.rows[0].days, 3);
});

test("only Drive-shaped ids reach a Drive URL", () => {
  assert.equal(isDriveFileId("1AbC_dEf-2345678901"), true);
  assert.equal(isDriveFileId("../../about"), false);
  assert.equal(isDriveFileId("short"), false);
});

test("a typed actual wins; otherwise the ledger entries are summed", () => {
  assert.equal(lineActualCents(5_000, [100, 200]), 5_000);
  assert.equal(lineActualCents(0, [100]), 0);
  assert.equal(lineActualCents(null, [100, 200]), 300);
  assert.equal(lineActualCents(null, []), null);
});
