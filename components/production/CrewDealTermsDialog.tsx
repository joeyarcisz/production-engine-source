"use client";

import { useState } from "react";
import DialogShell from "@/components/admin/DialogShell";
import {
  DEFAULT_DEAL_TERMS,
  DEFAULT_MEAL_PENALTY_AFTER_HOURS,
  DEAL_TERMS_COLUMN_KEYS,
  formatDealTerms,
  formatRatePercent,
  type DealTermsColumns,
} from "@/lib/crew-deal-terms";
import { dollarsToCents } from "@/lib/money";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";

type Draft = Record<keyof DealTermsColumns, string>;

type FieldKind = "hours" | "rate" | "money";

const FIELDS: { key: keyof DealTermsColumns; label: string; kind: FieldKind; hint: string }[] = [
  { key: "guaranteedHours", label: "Guaranteed hours", kind: "hours", hint: `${DEFAULT_DEAL_TERMS.guaranteedHours}` },
  { key: "overtimeAfterHours", label: "Overtime after (hours)", kind: "hours", hint: `${DEFAULT_DEAL_TERMS.overtimeAfterHours}` },
  { key: "overtimeRatePercent", label: "Overtime rate (x)", kind: "rate", hint: formatRatePercent(DEFAULT_DEAL_TERMS.overtimeRatePercent).replace("x", "") },
  { key: "doubleTimeAfterHours", label: "Double time after (hours)", kind: "hours", hint: `${DEFAULT_DEAL_TERMS.doubleTimeAfterHours}` },
  { key: "doubleTimeRatePercent", label: "Double time rate (x)", kind: "rate", hint: formatRatePercent(DEFAULT_DEAL_TERMS.doubleTimeRatePercent).replace("x", "") },
  { key: "perDiemCents", label: "Per diem ($ per day)", kind: "money", hint: "None" },
  { key: "mileageRateCents", label: "Mileage ($ per mile)", kind: "money", hint: "None" },
  { key: "mealPenaltyCents", label: "Meal penalty ($ per half hour)", kind: "money", hint: "None" },
  { key: "mealPenaltyAfterHours", label: "Meal owed after (hours)", kind: "hours", hint: `${DEFAULT_MEAL_PENALTY_AFTER_HOURS}` },
];

function toDraft(columns: Partial<DealTermsColumns>): Draft {
  const draft = {} as Draft;
  for (const field of FIELDS) {
    const value = columns[field.key];
    draft[field.key] =
      value == null ? "" : field.kind === "hours" ? String(value) : String(value / 100);
  }
  return draft;
}

/**
 * Reads the form back into column units. Empty means null (the default rule,
 * or no per diem / mileage). Returns an error sentence for the first field
 * that is not a number; the server still owns the range and cross-field rules.
 */
function fromDraft(draft: Draft): { terms: DealTermsColumns } | { error: string } {
  const terms = {} as DealTermsColumns;
  for (const field of FIELDS) {
    const raw = draft[field.key].replace(/[$,\s]/g, "").replace(/x$/i, "");
    if (!raw) {
      terms[field.key] = null;
      continue;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return { error: `${field.label} must be a number, or left empty.` };
    if (field.kind === "hours") {
      if (!Number.isInteger(value)) return { error: `${field.label} must be whole hours.` };
      terms[field.key] = value;
    } else {
      terms[field.key] = field.kind === "rate" ? Math.round(value * 100) : dollarsToCents(value);
    }
  }
  return { terms };
}

/**
 * Mounted only while open and keyed by crew line, so each opening starts from
 * what is saved rather than a stale draft.
 */
export default function CrewDealTermsDialog({
  open,
  onClose,
  projectId,
  crew,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  crew: { id: string; name: string; kitFee: number | null } & Partial<DealTermsColumns>;
  onSaved: (terms: DealTermsColumns) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(crew));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsed = fromDraft(draft);
  const kitFeeCents = crew.kitFee != null ? dollarsToCents(crew.kitFee) : null;
  const preview = "terms" in parsed ? formatDealTerms(parsed.terms, kitFeeCents) : null;

  const save = async () => {
    if (!("terms" in parsed)) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const dealTerms = Object.fromEntries(DEAL_TERMS_COLUMN_KEYS.map((key) => [key, parsed.terms[key]]));
      const res = await fetch(`/api/production/projects/${projectId}/crew/${crew.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ dealTerms }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Could not save the terms. Try again."));
      onSaved(parsed.terms);
      onClose();
    } catch (err) {
      setError(displayErrorMessage(err, "Could not save the terms. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel placeholder:text-muted/70";

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title={`Terms for ${crew.name}`}
      description="Leave a box empty to use the default. These go on the deal memo and will price this person's timecards."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-2 gap-3 items-end">
          {FIELDS.map((field) => (
            <label key={field.key} className="block">
              <span className="block text-[10px] uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]">
                {field.label}
              </span>
              <input
                type="text"
                inputMode={field.kind === "hours" ? "numeric" : "decimal"}
                value={draft[field.key]}
                placeholder={field.kind === "money" ? field.hint : `Default ${field.hint}`}
                onChange={(event) => {
                  const value = event.target.value;
                  setDraft((prev) => ({ ...prev, [field.key]: value }));
                  setError(null);
                }}
                className={inputClasses}
              />
            </label>
          ))}
        </div>
        {preview ? (
          <p className="text-xs text-chrome border border-card-border/60 px-3 py-2">
            <span className="text-muted uppercase tracking-widest text-[10px] block mb-1 font-[family-name:var(--font-heading)]">
              Deal memo will say
            </span>
            {preview}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 text-[10px] uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-11 px-5 bg-steel text-black text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save terms"}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}
