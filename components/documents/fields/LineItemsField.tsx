"use client";

import React, { useEffect } from "react";
import FormField from "./FormField";
import { coerceLineItemRows, type LineItemEntry } from "@/lib/document-types";

// Renders dynamic rows of {description, qty, unitPrice, amount} for the
// client-invoice template. Each row computes amount = qty * unitPrice live.
// On any change, this component patches the whole formData with:
//   - lineItems: the new array
//   - subtotal: sum of all line amounts
//   - totalDue: subtotal - discount + salesTax (reads siblings from formData)
// so the user does not have to manually keep three fields in agreement.
//
// Accepts legacy string-shape lineItems on first mount: regex-parses each
// line and converts to structured rows so opening an old document does not
// nuke the data. Once the user edits and saves, the structured shape wins.

const inputClass =
  "w-full bg-black border border-card-border rounded px-2 py-1.5 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
const readOnlyClass =
  "w-full bg-card border border-card-border rounded px-2 py-1.5 text-chrome text-sm cursor-not-allowed";

interface LineItemsFieldProps {
  name: string;
  label: string;
  value: unknown;
  formData: Record<string, unknown>;
  onPatch: (patch: Record<string, unknown>) => void;
  required?: boolean;
  readOnly?: boolean;
  helpText?: string;
  error?: string;
}

const EMPTY_ROW: LineItemEntry = { description: "", qty: 1, unitPrice: 0, amount: 0 };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function numberFrom(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const n = Number(value.replace(/[$,]/g, "").trim());
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function computeDerived(rows: LineItemEntry[], formData: Record<string, unknown>) {
  const subtotal = round2(rows.reduce((sum, r) => sum + (Number.isFinite(r.amount) ? r.amount : 0), 0));
  const discount = numberFrom(formData.discount);
  const salesTax = numberFrom(formData.salesTax);
  const totalDue = round2(subtotal - discount + salesTax);
  return { subtotal, totalDue };
}

export default function LineItemsField({
  name,
  label,
  value,
  formData,
  onPatch,
  required,
  readOnly,
  helpText,
  error,
}: LineItemsFieldProps) {
  const rows: LineItemEntry[] = coerceLineItemRows(value);

  // One-time legacy migration: if the stored value is a non-empty string,
  // parse it into rows and write back as structured data so subsequent
  // renders use the array path.
  useEffect(() => {
    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = coerceLineItemRows(value);
      if (parsed.length > 0) {
        const derived = computeDerived(parsed, formData);
        onPatch({ [name]: parsed, subtotal: derived.subtotal, totalDue: derived.totalDue });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const writeRows = (next: LineItemEntry[]) => {
    const derived = computeDerived(next, formData);
    onPatch({ [name]: next, subtotal: derived.subtotal, totalDue: derived.totalDue });
  };

  const updateRow = (index: number, patch: Partial<LineItemEntry>) => {
    const next = rows.map((row, i) => {
      if (i !== index) return row;
      const merged = { ...row, ...patch };
      const qty = Number.isFinite(merged.qty) ? merged.qty : 0;
      const unitPrice = Number.isFinite(merged.unitPrice) ? merged.unitPrice : 0;
      // amount is derived unless the user explicitly typed into the amount
      // field (we let amount overrides win when supplied, since some lines
      // are flat fees without qty/unitPrice semantics).
      if (patch.amount === undefined) {
        merged.amount = round2(qty * unitPrice);
      }
      return merged;
    });
    writeRows(next);
  };

  const addRow = () => writeRows([...rows, { ...EMPTY_ROW }]);
  const removeRow = (index: number) => writeRows(rows.filter((_, i) => i !== index));

  const derivedTotals = computeDerived(rows, formData);

  return (
    <FormField label={label} required={required} readOnly={readOnly} helpText={helpText} error={error}>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_80px_120px_120px_40px] gap-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          <span>Description</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Rate</span>
          <span className="text-right">Amount</span>
          <span />
        </div>
        {rows.length === 0 ? (
          <p className="text-xs text-muted italic">No line items yet. Add one below.</p>
        ) : (
          rows.map((row, index) => (
            <div key={index} className="grid grid-cols-[1fr_80px_120px_120px_40px] gap-2 items-center">
              <input
                type="text"
                value={row.description}
                onChange={(e) => updateRow(index, { description: e.target.value })}
                placeholder="Service description"
                readOnly={readOnly}
                className={readOnly ? readOnlyClass : inputClass}
              />
              <input
                type="number"
                value={row.qty === 0 && !row.description ? "" : row.qty}
                onChange={(e) => updateRow(index, { qty: e.target.value === "" ? 0 : Number(e.target.value) })}
                min={0}
                step={1}
                readOnly={readOnly}
                className={`${readOnly ? readOnlyClass : inputClass} text-right`}
              />
              <input
                type="number"
                value={row.unitPrice === 0 && !row.description ? "" : row.unitPrice}
                onChange={(e) => updateRow(index, { unitPrice: e.target.value === "" ? 0 : Number(e.target.value) })}
                min={0}
                step={0.01}
                placeholder="0.00"
                readOnly={readOnly}
                className={`${readOnly ? readOnlyClass : inputClass} text-right`}
              />
              <input
                type="number"
                value={row.amount === 0 && !row.description ? "" : row.amount}
                onChange={(e) => updateRow(index, { amount: e.target.value === "" ? 0 : Number(e.target.value) })}
                min={0}
                step={0.01}
                placeholder="0.00"
                readOnly={readOnly}
                className={`${readOnly ? readOnlyClass : inputClass} text-right`}
              />
              {readOnly ? (
                <span />
              ) : (
                <button
                  type="button"
                  onClick={() => removeRow(index)}
                  aria-label="Remove line"
                  className="text-muted hover:text-red-300 text-sm"
                >
                  ×
                </button>
              )}
            </div>
          ))
        )}
        {!readOnly ? (
          <button
            type="button"
            onClick={addRow}
            className="text-[10px] uppercase tracking-widest border border-card-border px-2 py-1 text-steel hover:border-steel font-[family-name:var(--font-heading)]"
          >
            + Add line
          </button>
        ) : null}
        <div className="flex justify-end gap-4 text-xs text-muted pt-1 border-t border-card-border/40">
          <span>
            Subtotal <span className="text-white">${derivedTotals.subtotal.toFixed(2)}</span>
          </span>
          <span>
            Total <span className="text-white">${derivedTotals.totalDue.toFixed(2)}</span>
          </span>
        </div>
      </div>
    </FormField>
  );
}
