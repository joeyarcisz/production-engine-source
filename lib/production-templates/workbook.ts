// Server-only: imports exceljs, which must never reach a client bundle.
import ExcelJS from "exceljs";
import type {
  ProductionCellType,
  ProductionDocumentColumn,
  ProductionDocumentField,
  ProductionDocumentSchema,
} from "@/lib/production-document-library-types";

export interface TemplateWorkbookOptions {
  sheetName: string;
  title: string;
  pageUrl: string;
}

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF2EFE8" },
};
const THIN: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FF9A9A9A" } };
const BOX: Partial<ExcelJS.Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const LONG_TABLES = new Set(["schedule", "crewCalls", "talentCalls"]);

function numFmtFor(type: ProductionCellType): string | undefined {
  if (type === "date") return "yyyy-mm-dd";
  if (type === "time") return "h:mm AM/PM";
  if (type === "currency") return '"$"#,##0.00';
  return undefined;
}

function validationFor(
  type: ProductionCellType,
  options?: string[],
): ExcelJS.DataValidation | undefined {
  if (type === "checkbox") {
    return { type: "list", allowBlank: true, formulae: ['"Yes,No"'] };
  }
  if (type === "select" && options && options.length > 0) {
    const list = options.map((option) => option.replace(/[",]/g, " ")).join(",");
    return { type: "list", allowBlank: true, formulae: [`"${list}"`] };
  }
  return undefined;
}

function styleWriteIn(
  cell: ExcelJS.Cell,
  item: Pick<ProductionDocumentColumn, "type" | "options">,
): void {
  cell.border = BOX;
  const numFmt = numFmtFor(item.type);
  if (numFmt) cell.numFmt = numFmt;
  const validation = validationFor(item.type, item.options);
  if (validation) cell.dataValidation = validation;
  cell.alignment = { vertical: "top", wrapText: item.type === "textarea" };
}

export async function buildTemplateWorkbook(
  template: ProductionDocumentSchema,
  options: TemplateWorkbookOptions,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Production Engine";
  workbook.title = options.title;

  const sheet = workbook.addWorksheet(options.sheetName, {
    pageSetup: {
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      orientation: "portrait",
    },
  });

  let width = 2;
  for (const section of template.sections) {
    for (const field of section.fields) {
      if (field.type === "table") width = Math.max(width, field.columns?.length ?? 0);
    }
  }
  for (let i = 1; i <= width; i += 1) sheet.getColumn(i).width = i === 1 ? 28 : 22;

  let row = 1;
  const mergeRow = (r: number, from = 1) => {
    if (width > from) sheet.mergeCells(r, from, r, width);
  };

  const titleCell = sheet.getCell(row, 1);
  titleCell.value = options.title;
  titleCell.font = { bold: true, size: 16 };
  mergeRow(row);
  row += 1;

  const linkCell = sheet.getCell(row, 1);
  linkCell.value = {
    text: `Free template from Production Engine: ${options.pageUrl}`,
    hyperlink: options.pageUrl,
  };
  linkCell.font = { italic: true, color: { argb: "FF6B6B6B" } };
  mergeRow(row);
  row += 2;

  for (const section of template.sections) {
    const head = sheet.getCell(row, 1);
    head.value = section.title;
    head.font = { bold: true, size: 12 };
    head.fill = HEADER_FILL;
    mergeRow(row);
    row += 1;

    if (section.description) {
      const note = sheet.getCell(row, 1);
      note.value = section.description;
      note.font = { italic: true, color: { argb: "FF6B6B6B" } };
      note.alignment = { wrapText: true, vertical: "top" };
      mergeRow(row);
      row += 1;
    }

    for (const field of section.fields as ProductionDocumentField[]) {
      if (field.type === "table") {
        const columns = field.columns ?? [];
        const label = sheet.getCell(row, 1);
        label.value = field.label;
        label.font = { bold: true };
        row += 1;

        columns.forEach((column, index) => {
          const cell = sheet.getCell(row, index + 1);
          cell.value = column.label;
          cell.font = { bold: true };
          cell.fill = HEADER_FILL;
          cell.border = { bottom: { style: "medium", color: { argb: "FF4A4A4A" } } };
          cell.alignment = { wrapText: true, vertical: "top" };
        });
        row += 1;

        const count = LONG_TABLES.has(field.name) ? 10 : 6;
        for (let r = 0; r < count; r += 1) {
          columns.forEach((column, index) => {
            styleWriteIn(sheet.getCell(row, index + 1), column);
          });
          row += 1;
        }
      } else {
        const label = sheet.getCell(row, 1);
        label.value = field.label;
        label.font = { bold: true };
        label.alignment = { vertical: "top", wrapText: true };
        for (let c = 2; c <= width; c += 1) {
          sheet.getCell(row, c).border = BOX;
        }
        if (width > 2) sheet.mergeCells(row, 2, row, width);
        styleWriteIn(sheet.getCell(row, 2), { type: field.type, options: field.options });
        if (field.type === "textarea") sheet.getRow(row).height = 48;
        row += 1;
      }
    }
    row += 1;
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
