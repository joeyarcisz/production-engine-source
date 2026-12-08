import type { ProductionDocumentColumn, ProductionDocumentField, ProductionDocumentSchema, ProductionDocumentValues } from "./production-document-library-types";
import { normalizeProductionDocumentData, productionDocumentRows } from "./production-document-data";

const escape = (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function display(field: ProductionDocumentColumn | ProductionDocumentField, value: unknown): string {
  if (value === undefined || value === null || value === "") return "Not provided";
  if (field.type === "checkbox") return value === true ? "Yes" : "No";
  if (field.type === "currency" && typeof value === "number") return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
  return typeof value === "object" ? "Not provided" : escape(value);
}

export function buildProductionDocumentHtml(template: ProductionDocumentSchema, data: ProductionDocumentValues, context: { status: string; projectName?: string; statusLabel?: string }): string {
  const values = normalizeProductionDocumentData(template, data);
  const title = typeof values.documentTitle === "string" && values.documentTitle.trim() ? values.documentTitle : template.name;
  const status = context.statusLabel ?? (context.status === "COMPLETED" ? "Completed working document" : "Draft");
  const sections = template.sections.map((section) => `<section><h2>${escape(section.title)}</h2>${section.fields.map((field) => {
    if (field.type !== "table") return `<div class="field"><h3>${escape(field.label)}</h3><p>${display(field, values[field.name])}</p></div>`;
    const columns = field.columns ?? [];
    const rows = productionDocumentRows(values[field.name]);
    const totalColumns = columns.filter((column) => column.type === "currency" && /amount|total|cost|variance/i.test(column.name) && !/rate/i.test(column.name));
    const totals = rows.length && totalColumns.length ? `<p class="totals">${totalColumns.map((column) => `${escape(column.label)} total: ${display(column, rows.reduce((sum, row) => sum + (typeof row[column.name] === "number" ? row[column.name] as number : 0), 0))}`).join(" · ")}</p>` : "";
    return `<div class="rows"><h3>${escape(field.label)}</h3>${rows.length ? `<table><thead><tr>${columns.map((column) => `<th>${escape(column.label)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map((column) => `<td>${display(column, row[column.name])}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "<p>No rows recorded.</p>"}${totals}</div>`;
  }).join("")}</section>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>body{font:14px/1.5 system-ui,sans-serif;color:#211d18;max-width:1100px;margin:32px auto;padding:0 24px}header{border-bottom:2px solid #211d18;padding-bottom:16px}h1{font-size:28px;line-height:1.2}h2{font-size:18px;margin-top:28px;border-bottom:1px solid #bbb;padding-bottom:6px}h3{font-size:12px;margin:12px 0 3px;color:#514b43}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0 12px}.meta{color:#514b43;font-size:12px}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}th,td{border:1px solid #c9c5bb;text-align:left;vertical-align:top;padding:6px;overflow-wrap:anywhere;white-space:pre-wrap}th{background:#eeece4}thead{display:table-header-group}tr,.field{break-inside:avoid}footer{margin-top:28px;border-top:1px solid #bbb;padding-top:10px;font-size:11px;color:#514b43}@page{size:A4 landscape;margin:14mm}@media print{body{margin:0;padding:0;max-width:none}h2,h3{break-after:avoid}}</style></head><body><header><p class="meta">${escape(template.name)} · ${status}</p><h1>${escape(title)}</h1>${context.projectName ? `<p class="meta">Project: ${escape(context.projectName)}</p>` : ""}</header>${sections}<footer>Working document · ${status}</footer></body></html>`;
}
