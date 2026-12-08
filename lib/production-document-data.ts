import type { ProductionDocumentColumn, ProductionDocumentField, ProductionDocumentRow, ProductionDocumentSchema, ProductionDocumentValues } from "./production-document-library-types";

const empty = (value: unknown) => value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim());
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function productionDocumentRows(value: unknown): ProductionDocumentRow[] {
  return Array.isArray(value) ? value.filter(object) as ProductionDocumentRow[] : [];
}

function scalarError(field: ProductionDocumentColumn | ProductionDocumentField, value: unknown, complete: boolean): string | undefined {
  if (empty(value)) return complete && field.required ? `${field.label} is required.` : undefined;
  if (field.type === "number" || field.type === "currency") {
    return typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1_000_000_000_000
      ? `${field.label} must be a finite number.` : undefined;
  }
  if (field.type === "checkbox") return typeof value === "boolean" ? undefined : `${field.label} must be checked or unchecked.`;
  if (typeof value !== "string") return `${field.label} must be text.`;
  if (value.length > 50_000) return `${field.label} is too long (50,000 characters maximum).`;
  if (field.type === "select" && !field.options?.includes(value)) return `Choose an option for ${field.label}.`;
  if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `Enter a valid email for ${field.label}.`;
  if (field.type === "date") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return `Enter a valid date for ${field.label}.`;
    const parsed = new Date(`${value}T12:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return `Enter a valid date for ${field.label}.`;
  }
  if (field.type === "time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return `Enter a valid time for ${field.label}.`;
  if (field.type === "url") {
    try {
      if (!["https:", "http:"].includes(new URL(value).protocol)) return `Use an https or http link for ${field.label}.`;
    } catch { return `Enter a valid link for ${field.label}.`; }
  }
  return undefined;
}

/** Validate before normalizing so malformed arrays and unknown keys are not silently dropped. */
export function validateProductionDocumentData(template: ProductionDocumentSchema, data: ProductionDocumentValues, complete = false): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!object(data)) return { _form: "Document values must be an object." };
  if (JSON.stringify(data).length > 1_000_000) return { _form: "This document is too large. Keep it below 1 MB." };
  const fields = template.sections.flatMap((section) => section.fields);
  const names = new Set(fields.map((field) => field.name));
  for (const key of Object.keys(data)) if (!names.has(key)) errors[key] = "This field is not part of the template.";
  for (const field of fields) {
    const value = data[field.name];
    if (field.type !== "table") {
      const error = scalarError(field, value, complete);
      if (error) errors[field.name] = error;
      continue;
    }
    if (empty(value)) {
      if (complete && field.required) errors[field.name] = `${field.label} requires at least one row.`;
      continue;
    }
    if (!Array.isArray(value) || value.some((row) => !object(row))) {
      errors[field.name] = `${field.label} must contain rows of values.`;
      continue;
    }
    if (value.length > 500) { errors[field.name] = `${field.label} allows up to 500 rows.`; continue; }
    if (complete && field.required && value.length === 0) errors[field.name] = `${field.label} requires at least one row.`;
    const columns = field.columns ?? [];
    const columnNames = new Set(columns.map((column) => column.name));
    value.forEach((row: Record<string, unknown>, index) => {
      for (const key of Object.keys(row)) if (!columnNames.has(key)) errors[`${field.name}.${index}.${key}`] = "This column is not part of the template.";
      for (const column of columns) {
        // Derived amounts are always recomputed. Their inputs are validated.
        if (column.calculation) continue;
        const error = scalarError(column, row[column.name], complete);
        if (error) errors[`${field.name}.${index}.${column.name}`] = error;
      }
    });
  }
  return errors;
}

/** Create a JSON-safe copy and recompute row arithmetic from declared inputs. */
export function normalizeProductionDocumentData(template: ProductionDocumentSchema, data: ProductionDocumentValues): ProductionDocumentValues {
  const normalized: ProductionDocumentValues = {};
  for (const field of template.sections.flatMap((section) => section.fields)) {
    if (data[field.name] === undefined) continue;
    if (field.type !== "table") { normalized[field.name] = data[field.name]; continue; }
    normalized[field.name] = productionDocumentRows(data[field.name]).map((source) => {
      const row: ProductionDocumentRow = {};
      for (const column of field.columns ?? []) {
        if (!column.calculation) {
          if (source[column.name] !== undefined) row[column.name] = source[column.name];
          continue;
        }
        const values = column.calculation.fields.map((name) => row[name]);
        if (!values.length || values.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
          row[column.name] = "";
          continue;
        }
        const numbers = values as number[];
        const result = column.calculation.operation === "multiply" ? numbers.reduce((a, b) => a * b, 1)
          : column.calculation.operation === "subtract" ? numbers.slice(1).reduce((a, b) => a - b, numbers[0])
          : numbers.reduce((a, b) => a + b, 0);
        const precision = column.type === "currency" ? 100 : 10_000;
        row[column.name] = Number.isFinite(result) ? Math.round((result + Number.EPSILON) * precision) / precision : "";
      }
      return row;
    });
  }
  return normalized;
}
