"use client";

import { useState } from "react";
import { MONEY_INPUT_PROPS, parseMoneyOr } from "@/lib/money-input";
import { dollarsToCents, formatCents } from "@/lib/money";
import {
  computeLineTotalDollars,
  convertUnitRateForRateType,
} from "@/lib/estimate-line-math";

type LineItemData = {
  id?: string;
  name: string;
  category: string;
  department: string | null;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
  isOwnerLabor?: boolean;
  notes: string | null;
};

interface LineItemRowProps {
  item: LineItemData;
  onChange: (updated: LineItemData) => void;
  onRemove: () => void;
  readOnly?: boolean;
  referenceTotal?: number;
  /**
   * Sections the row may be filed under. Supplying them turns the name into an
   * editable field and adds the section picker: a row a producer typed by hand
   * was previously write-once, correctable only by deleting it and adding it
   * back, which lost its id and its place in the order.
   */
  categoryOptions?: readonly { value: string; label: string }[];
  /** Rate types the row may switch between (flat, per-day, per-mile, percent). */
  rateTypeOptions?: readonly { value: string; label: string }[];
  /** Trade places with the row above in the same section. Omitted at the top. */
  onMoveUp?: () => void;
  /** Trade places with the row below in the same section. Omitted at the bottom. */
  onMoveDown?: () => void;
  /** Whether the line counts toward sales tax. Shown in the row's edit panel. */
  taxable?: boolean;
  onTaxableChange?: (taxable: boolean) => void;
}

/**
 * The save route's limits (lib/money-fields.ts): quantity 0 to 9,999, days a
 * whole number 0 to 365. Held here too, so the row never shows a total for a
 * value Save then refuses far from the line that caused it.
 */
function clampQuantity(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(9_999, Math.max(0, value));
}
function clampDays(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(365, Math.max(0, Math.round(value)));
}

function isPercentRate(rateType: string) {
  return rateType.startsWith("PERCENT_OF_");
}

// The preview calls the SAME function the write paths call, so what the
// producer sees on screen is exactly what lands in lineTotalCents. Keeping a
// parallel float implementation here is what made client and server disagree:
// this one rounded at the end, the server quantized the rate to cents first,
// and a $1.005 day rate over 2 days came out 201 here and 200 there.
function computeLineTotal(
  unitRate: number,
  quantity: number,
  days: number,
  rateType: string,
  referenceTotal = 0,
) {
  return computeLineTotalDollars(unitRate, quantity, days, rateType, referenceTotal);
}

function rateSuffix(rateType: string) {
  if (rateType === "DAY") return "/day";
  if (rateType === "HOUR") return "/hr";
  if (rateType === "PER_MILE") return "/mi";
  if (isPercentRate(rateType)) return "%";
  return "";
}

export default function LineItemRow({
  item,
  onChange,
  onRemove,
  readOnly = false,
  referenceTotal = 0,
  categoryOptions,
  rateTypeOptions,
  onMoveUp,
  onMoveDown,
  taxable,
  onTaxableChange,
}: LineItemRowProps) {
  const isPerMile = item.rateType === "PER_MILE";
  const isPercent = isPercentRate(item.rateType);
  const editableIdentity =
    !readOnly && Boolean(categoryOptions?.length) && Boolean(rateTypeOptions?.length);
  // The arrow column is reserved on every editable row, matching the remove
  // column below: a row that happens to be alone in its section would
  // otherwise sit two characters left of every other row in the table.
  const reorderable = !readOnly;
  // Name, section, rate type and tax sit behind a per-row Edit toggle so each
  // line is one row. A fresh custom line has no name yet, so it opens ready.
  const [editing, setEditing] = useState(!item.name);

  function handleChange(field: string, value: string | number) {
    const updated = { ...item, [field]: value };
    updated.lineTotal = computeLineTotal(
      updated.unitRate,
      updated.quantity,
      updated.days,
      updated.rateType,
      referenceTotal,
    );
    onChange(updated);
  }

  // Switching the rate type crosses a unit boundary. `unitRate` is dollars on
  // a DAY line, cents per mile on a PER_MILE line, and a bare percent on a
  // PERCENT_OF_* line, so carrying the raw number across would turn a
  // $1,200/day rate into $12.00/mile. Convert through the shared function the
  // rest of the money layer uses rather than reinterpreting the digits.
  function handleRateTypeChange(nextRateType: string) {
    const nextUnitRate = convertUnitRateForRateType(
      item.unitRate,
      item.rateType,
      nextRateType,
    );
    const updated = { ...item, rateType: nextRateType, unitRate: nextUnitRate };
    updated.lineTotal = computeLineTotal(
      updated.unitRate,
      updated.quantity,
      updated.days,
      updated.rateType,
      referenceTotal,
    );
    onChange(updated);
  }

  // PER_MILE: display rate in dollars, store in cents
  const displayRate = isPerMile ? (item.unitRate / 100) : item.unitRate;

  function handleRateChange(displayValue: number) {
    if (isPerMile) {
      handleChange("unitRate", Math.round(displayValue * 100));
    } else {
      handleChange("unitRate", displayValue);
    }
  }

  // Shared input chrome. Width is set per-field: full-bleed and flexible on
  // mobile (so three inputs + a total fit a phone without horizontal scroll),
  // fixed on sm+ so the columns line up under the desktop header.
  const inputBase =
    "min-w-0 flex-1 bg-transparent border border-card-border/50 rounded px-2 py-0 text-xs text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50 disabled:opacity-60 disabled:cursor-not-allowed sm:flex-none";
  const fieldLabel =
    "mb-1 block text-[8px] uppercase tracking-widest text-muted sm:hidden";

  return (
    <div className="border-b border-card-border/50 px-2 py-2.5 transition-colors hover:bg-white/[0.02] sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:py-0.5">
      {/* Item name (+ remove on mobile, where there is no trailing column) */}
      <div className="flex items-start justify-between gap-2 sm:min-w-0 sm:flex-1 sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-xs text-white">
          {reorderable && (
            <div className="flex shrink-0 flex-col leading-none">
              <button
                type="button"
                onClick={onMoveUp}
                disabled={!onMoveUp}
                title="Move up"
                aria-label={`Move ${item.name} up`}
                className="h-2.5 px-1 text-[8px] leading-[10px] text-muted transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
              >
                &#9650;
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={!onMoveDown}
                title="Move down"
                aria-label={`Move ${item.name} down`}
                className="h-2.5 px-1 text-[8px] leading-[10px] text-muted transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
              >
                &#9660;
              </button>
            </div>
          )}
          {item.isOwnerLabor && (
            <span
              className="text-[10px] text-yellow-400"
              title="Your own labor"
              aria-label="Your own labor"
              role="img"
            >
              &#9733;
            </span>
          )}
          {editableIdentity ? (
            <button
              type="button"
              onClick={() => setEditing((open) => !open)}
              aria-expanded={editing}
              title="Edit name, section, rate type and tax"
              className="min-w-0 flex-1 break-words text-left transition-colors hover:text-steel"
            >
              {item.name || "Untitled line"}
            </button>
          ) : (
            <span className="truncate">{item.name}</span>
          )}
        </div>
        {!readOnly && (
          <button
            onClick={onRemove}
            className="shrink-0 px-1 text-sm text-muted transition-colors hover:text-red-400 sm:hidden"
            title="Remove item"
            aria-label={`Remove ${item.name}`}
          >
            &times;
          </button>
        )}
      </div>

      {/* Editable fields + computed total. 4-up labeled grid on mobile, inline
          fixed-width columns on sm+ to align with the table header. */}
      <div className="mt-3 grid grid-cols-4 items-end gap-2 sm:mt-0 sm:flex sm:items-center sm:gap-2">
        {/* Rate */}
        <div className="min-w-0 sm:w-28">
          <span className={fieldLabel}>Rate</span>
          <div className="flex items-center gap-1">
            <input
              {...(isPercent
                ? ({ type: "number", step: "0.5", inputMode: "decimal" } as const)
                : MONEY_INPUT_PROPS)}
              min={0}
              value={displayRate}
              onChange={(e) => handleRateChange(parseMoneyOr(e.target.value, 0))}
              readOnly={readOnly}
              disabled={readOnly}
              aria-label={`Rate for ${item.name}`}
              className={`${inputBase} text-right sm:w-20`}
            />
            <span className="shrink-0 text-[9px] text-muted">{rateSuffix(item.rateType)}</span>
          </div>
        </div>

        {/* Qty */}
        <div className="min-w-0 sm:w-20">
          <span className={fieldLabel}>Qty</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              value={item.quantity}
              step={1}
              min={0}
              max={9_999}
              onChange={(e) => handleChange("quantity", clampQuantity(Number(e.target.value)))}
              readOnly={readOnly}
              disabled={readOnly}
              aria-label={`Quantity for ${item.name}`}
              className={`${inputBase} text-center sm:w-16`}
            />
            {isPerMile && <span className="shrink-0 text-[9px] text-muted">mi</span>}
          </div>
        </div>

        {/* Days */}
        <div className="min-w-0 sm:w-16">
          <span className={fieldLabel}>Days</span>
          <input
            type="number"
            value={item.days}
            min={0}
            max={365}
            step={1}
            onChange={(e) => handleChange("days", clampDays(Number(e.target.value)))}
            readOnly={readOnly}
            disabled={readOnly}
            aria-label={`Days for ${item.name}`}
            className={`${inputBase} block w-full text-center sm:w-14`}
          />
        </div>

        {/* Total */}
        <div className="min-w-0 text-right sm:w-24">
          <span className={fieldLabel}>Total</span>
          <span className="block truncate font-mono text-xs text-white">
            {formatCents(dollarsToCents(item.lineTotal))}
          </span>
        </div>
      </div>

      {/* Remove (desktop): reserve the column even when read-only so rows
          stay aligned under the header. */}
      <div className="hidden shrink-0 leading-none sm:block sm:w-6">
        {!readOnly && (
          <button
            onClick={onRemove}
            className="px-1 text-sm text-muted transition-colors hover:text-red-400"
            title="Remove item"
            aria-label={`Remove ${item.name}`}
          >
            &times;
          </button>
        )}
      </div>

      {/* Edit panel: name, section, rate type, tax. Changing the section moves
          the row to that section's group on the next render; changing the rate
          type re-runs the same shared line math the save uses. */}
      {editableIdentity && editing && (
        <div className="mt-2 flex flex-wrap items-center gap-2 sm:basis-full sm:pl-6">
          <input
            type="text"
            value={item.name}
            onChange={(e) => handleChange("name", e.target.value)}
            placeholder="Line item name"
            // A new custom line opens here with its name empty, so typing
            // starts at the name instead of hunting for the row.
            autoFocus={!item.name}
            aria-label={`Name for ${item.name}`}
            className={`${inputBase} w-full sm:w-64`}
          />
          <select
            value={item.category}
            onChange={(e) => handleChange("category", e.target.value)}
            aria-label={`Section for ${item.name}`}
            className={`${inputBase} max-w-[52%] sm:max-w-none sm:w-52`}
          >
            {categoryOptions?.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-card">
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={item.rateType}
            onChange={(e) => handleRateTypeChange(e.target.value)}
            aria-label={`Rate type for ${item.name}`}
            className={`${inputBase} max-w-[40%] sm:max-w-none sm:w-32`}
          >
            {rateTypeOptions?.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-card">
                {opt.label}
              </option>
            ))}
          </select>
          <textarea
            value={item.notes ?? ""}
            onChange={(e) => handleChange("notes", e.target.value)}
            placeholder="Notes for this line (internal)"
            aria-label={`Notes for ${item.name || "this line"}`}
            rows={2}
            className={`${inputBase} w-full resize-y py-1 sm:basis-full`}
          />
          {onTaxableChange && (
            <label className="flex items-center gap-2 text-[10px] text-muted">
              <input
                type="checkbox"
                checked={taxable ?? false}
                onChange={(e) => onTaxableChange(e.target.checked)}
                className="h-4 w-4 accent-steel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-steel/60"
              />
              <span>Taxable</span>
            </label>
          )}
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
