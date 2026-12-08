"use client";

import type {
  ProductionCellType,
  ProductionDocumentColumn,
  ProductionDocumentField,
  ProductionDocumentRow,
  ProductionDocumentSchema,
  ProductionDocumentValues,
} from "@/lib/production-document-library-types";
import { normalizeProductionDocumentData, productionDocumentRows } from "@/lib/production-document-data";

interface ProductionDocumentFieldsProps {
  template: ProductionDocumentSchema;
  values: ProductionDocumentValues;
  onChange: (values: ProductionDocumentValues) => void;
  errors?: Record<string, string>;
  readOnly?: boolean;
  /** Level of each section heading. The app's document page sits under its
   * own h1, so its sections are h2. A public page that nests the form inside
   * one of its own h2 sections passes 3 to keep the outline in order. */
  headingLevel?: 2 | 3;
}

const inputClass = "mt-1 w-full rounded border border-card-border bg-card px-3 py-2 text-sm text-steel shadow-sm outline-none focus:border-chrome focus:ring-2 focus:ring-chrome/20 disabled:cursor-not-allowed disabled:opacity-70";

function fieldId(name: string, row?: number, tableName?: string) {
  const prefix = tableName ? `production-document-${tableName}-row-${row ?? "field"}` : "production-document";
  return `${prefix}-${name}`;
}

function displayValue(value: unknown, type: ProductionCellType) {
  if (value === null || value === undefined || value === "") return "Not provided";
  if (type === "checkbox") return value ? "Yes" : "No";
  if (type === "currency") {
    const amount = Number(value);
    return Number.isFinite(amount)
      ? new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(amount)
      : String(value);
  }
  if (type === "date") {
    const date = new Date(`${String(value)}T00:00:00`);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
  }
  return String(value);
}

function FieldLabel({ field, id }: { field: ProductionDocumentField | ProductionDocumentColumn; id: string }) {
  return <label htmlFor={id} className="block text-sm font-medium text-steel">{field.label}{field.required ? <span className="ml-1 text-red-700">Required</span> : null}</label>;
}

function ScalarField({
  field,
  value,
  onValue,
  error,
  readOnly,
  row,
  tableName,
}: {
  field: ProductionDocumentField | ProductionDocumentColumn;
  value: unknown;
  onValue: (value: string | number | boolean) => void;
  error?: string;
  readOnly?: boolean;
  row?: number;
  tableName?: string;
}) {
  const id = fieldId(field.name, row, tableName);
  const describedBy = error ? `${id}-error` : field.helpText ? `${id}-help` : undefined;
  if (readOnly) {
    return <div><p className="text-xs font-medium uppercase tracking-wide text-chrome">{field.label}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm text-steel">{displayValue(value, field.type as ProductionCellType)}</p></div>;
  }
  const common = {
    id,
    name: field.name,
    className: inputClass,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy,
  };
  const stringValue = typeof value === "string" || typeof value === "number" ? String(value) : "";
  return (
    <div>
      <FieldLabel field={field} id={id} />
      {field.helpText ? <p id={`${id}-help`} className="mt-1 text-xs text-chrome">{field.helpText}</p> : null}
      {field.type === "textarea" ? (
        <textarea {...common} value={stringValue} rows={4} onChange={(event) => onValue(event.target.value)} />
      ) : field.type === "select" ? (
        <select {...common} value={stringValue} onChange={(event) => onValue(event.target.value)}>
          <option value="">Select {field.label}</option>
          {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      ) : field.type === "checkbox" ? (
        <input {...common} type="checkbox" checked={Boolean(value)} onChange={(event) => onValue(event.target.checked)} className="mt-3 h-4 w-4 rounded border-card-border text-chrome focus:ring-chrome" />
      ) : (
        <input {...common} type={field.type === "currency" ? "number" : field.type} step={field.type === "currency" || field.type === "number" ? "any" : undefined} value={stringValue} onChange={(event) => {
          const raw = event.target.value;
          onValue((field.type === "currency" || field.type === "number") && raw !== "" ? Number(raw) : raw);
        }} />
      )}
      {error ? <p id={`${id}-error`} className="mt-1 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}

function TableField({ field, rows, onChange, errors, readOnly, heading: Heading = "h3" }: { field: ProductionDocumentField; rows: ProductionDocumentRow[]; onChange: (rows: ProductionDocumentRow[]) => void; errors?: Record<string, string>; readOnly?: boolean; heading?: "h3" | "h4" }) {
  const columns = field.columns || [];
  const changeRow = (rowIndex: number, name: string, value: string | number | boolean) => onChange(rows.map((row, index) => index === rowIndex ? { ...row, [name]: value } : row));
  const addRow = () => onChange([...rows, {}]);
  const removeRow = (rowIndex: number) => onChange(rows.filter((_, index) => index !== rowIndex));
  const totalColumns = columns.filter((column) => column.type === "currency" && /amount|total|cost|variance/i.test(column.name) && !/rate/i.test(column.name));
  const totals = totalColumns.map((column) => <p key={column.name} className="mt-2 text-sm font-medium text-steel">{column.label} total: {new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(rows.reduce((sum, row) => sum + (Number(row[column.name]) || 0), 0))}</p>);
  if (readOnly) {
    return <div><Heading className="text-sm font-semibold text-steel">{field.label}</Heading>{rows.length === 0 ? <p className="mt-1 text-sm text-chrome">No rows.</p> : <div className="mt-3 space-y-3">{rows.map((row, rowIndex) => <fieldset key={rowIndex} className="rounded border border-card-border p-3"><legend className="px-1 text-sm font-medium text-steel">Row {rowIndex + 1}</legend><div className="grid gap-3 sm:grid-cols-2">{columns.map((column) => <ScalarField key={column.name} field={column} value={row[column.name]} onValue={() => undefined} readOnly row={rowIndex} tableName={field.name} />)}</div></fieldset>)}</div>}{totals}</div>;
  }
  return <fieldset className="rounded border border-card-border p-4" aria-describedby={errors?.[field.name] ? `${fieldId(field.name)}-error` : undefined}>
    <legend className="px-1 text-sm font-semibold text-steel">{field.label}</legend>
    {field.helpText ? <p className="mb-3 text-xs text-chrome">{field.helpText}</p> : null}
    <div className="space-y-3">{rows.map((row, rowIndex) => <fieldset key={rowIndex} className="rounded border border-card-border bg-card/40 p-3"><legend className="px-1 text-sm font-medium text-steel">Row {rowIndex + 1}</legend><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{columns.map((column) => <ScalarField key={column.name} field={column} value={row[column.name]} onValue={(value) => changeRow(rowIndex, column.name, value)} error={errors?.[`${field.name}.${rowIndex}.${column.name}`]} readOnly={Boolean(column.calculation)} row={rowIndex} tableName={field.name} />)}</div><button type="button" onClick={() => removeRow(rowIndex)} className="mt-3 text-sm font-medium text-red-700 underline underline-offset-2">Remove row {rowIndex + 1}</button></fieldset>)}</div>
    <button type="button" onClick={addRow} className="mt-3 rounded border border-card-border px-3 py-2 text-sm font-medium text-steel hover:bg-card-border/30">Add row</button>
    {totals}
    {errors?.[field.name] ? <p id={`${fieldId(field.name)}-error`} className="mt-2 text-sm text-red-700">{errors[field.name]}</p> : null}
  </fieldset>;
}

export default function ProductionDocumentFields({ template, values, onChange, errors, readOnly = false, headingLevel = 2 }: ProductionDocumentFieldsProps) {
  const SectionHeading = headingLevel === 3 ? "h3" : "h2";
  const tableHeading = headingLevel === 3 ? "h4" : "h3";
  const normalizedValues = normalizeProductionDocumentData(template, values);
  const update = (name: string, value: unknown) => onChange(normalizeProductionDocumentData(template, { ...values, [name]: value }));
  return <div className="space-y-7">{template.sections.map((section) => <section key={section.title} className="border-t border-card-border pt-5"><SectionHeading className="font-[family-name:var(--font-heading)] text-xl font-semibold uppercase tracking-wide text-steel">{section.title}</SectionHeading>{section.description ? <p className="mt-1 text-sm text-chrome">{section.description}</p> : null}<div className="mt-4 grid gap-4 sm:grid-cols-2">{section.fields.map((field) => field.type === "table" ? <div key={field.name} className="sm:col-span-2"><TableField field={field} heading={tableHeading} rows={productionDocumentRows(normalizedValues[field.name])} onChange={(rows) => update(field.name, rows)} errors={errors} readOnly={readOnly} /></div> : <ScalarField key={field.name} field={field} value={normalizedValues[field.name]} onValue={(value) => update(field.name, value)} error={errors?.[field.name]} readOnly={readOnly} />)}</div></section>)}</div>;
}
