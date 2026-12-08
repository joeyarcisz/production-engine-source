"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

/**
 * Phase 3: Standing rate card editor.
 *
 * Client component. Posts to /api/people/[id]/rate-card and triggers a
 * route refresh on success. Advisory rate state only; the form never
 * touches Locked rates (those live on Booking/DealMemo/ProjectCast).
 *
 * The form opens inline below the StandingRateSection header when the
 * producer clicks "Set standing rate" / "Edit standing rate". On success
 * the form collapses and the section re-renders with the new card.
 */

const UNIT_OPTIONS = [
  { value: "DAY", label: "Per day" },
  { value: "HALF_DAY", label: "Per half-day" },
  { value: "HOUR", label: "Per hour" },
  { value: "FLAT", label: "Flat" },
  { value: "PER_DELIVERABLE", label: "Per deliverable" },
] as const;

export interface StandingRateFormInitial {
  serviceLabel: string;
  dayRateDollars: string;
  halfDayRateDollars: string;
  kitFeeDollars: string;
  otMultiplier: string;
  unit: string;
  notes: string;
  effectiveDate: string;
}

export const EMPTY_RATE_FORM: StandingRateFormInitial = {
  serviceLabel: "",
  dayRateDollars: "",
  halfDayRateDollars: "",
  kitFeeDollars: "",
  otMultiplier: "",
  unit: "DAY",
  notes: "",
  effectiveDate: "",
};

interface Props {
  personId: string;
  initial: StandingRateFormInitial;
  onCancel: () => void;
  /**
   * Service label suggestions ("Key Grip", "AC", etc.), typically the
   * Person's known crew roles. Rendered as a datalist for autocomplete;
   * the input stays free-text so a producer can type a one-off service.
   */
  serviceSuggestions?: readonly string[];
  /**
   * Lock the service field. Set when editing an existing card so the
   * producer can't accidentally re-key a card to a different service
   * (which would create a duplicate active card instead of bumping the
   * current one).
   */
  lockServiceLabel?: boolean;
}

function dollarsToCentsOrNull(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export default function StandingRateForm({
  personId,
  initial,
  onCancel,
  serviceSuggestions,
  lockServiceLabel,
}: Props) {
  const router = useRouter();
  const [form, setForm] = useState<StandingRateFormInitial>(initial);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);

    const body = {
      serviceLabel: form.serviceLabel.trim(),
      dayRateCents: dollarsToCentsOrNull(form.dayRateDollars),
      halfDayRateCents: dollarsToCentsOrNull(form.halfDayRateDollars),
      kitFeeCents: dollarsToCentsOrNull(form.kitFeeDollars),
      otMultiplier: form.otMultiplier.trim() === "" ? null : form.otMultiplier.trim(),
      unit: form.unit,
      notes: form.notes.trim() === "" ? null : form.notes,
      effectiveDate: form.effectiveDate.trim() === "" ? null : form.effectiveDate,
    };

    try {
      const res = await fetch(`/api/people/${personId}/rate-card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The rate could not be saved. Try again."),
        );
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The rate could not be saved. Try again.",
        );
      }
      setStatus("sent");
      router.refresh();
      onCancel();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The rate could not be saved. Try again."),
      );
    }
  }

  function handleField<K extends keyof StandingRateFormInitial>(
    key: K,
    value: StandingRateFormInitial[K],
  ): void {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const datalistId = `service-suggestions-${personId}`;

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 border-t border-dashed border-card-border space-y-4 bg-card/40"
    >
      <Field
        label="Service"
        hint={
          lockServiceLabel
            ? "service is locked when editing an existing card"
            : "e.g. Key Grip, AC, Director of Photography"
        }
      >
        <input
          type="text"
          value={form.serviceLabel}
          onChange={(e) => handleField("serviceLabel", e.target.value)}
          placeholder="e.g. Key Grip"
          list={
            serviceSuggestions && serviceSuggestions.length > 0
              ? datalistId
              : undefined
          }
          readOnly={lockServiceLabel}
          aria-readonly={lockServiceLabel ? "true" : undefined}
          required
          className={`w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome ${
            lockServiceLabel ? "opacity-70 cursor-not-allowed" : ""
          }`}
        />
        {serviceSuggestions && serviceSuggestions.length > 0 ? (
          <datalist id={datalistId}>
            {serviceSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        ) : null}
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Day rate (USD)" hint="leave blank if not applicable">
          <input aria-label="e.g. 1200"
            type="text"
            inputMode="decimal"
            value={form.dayRateDollars}
            onChange={(e) => handleField("dayRateDollars", e.target.value)}
            placeholder="e.g. 1200"
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
        <Field label="Half-day rate (USD)">
          <input aria-label="e.g. 750"
            type="text"
            inputMode="decimal"
            value={form.halfDayRateDollars}
            onChange={(e) => handleField("halfDayRateDollars", e.target.value)}
            placeholder="e.g. 750"
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
        <Field label="Kit fee per day (USD)">
          <input aria-label="e.g. 150"
            type="text"
            inputMode="decimal"
            value={form.kitFeeDollars}
            onChange={(e) => handleField("kitFeeDollars", e.target.value)}
            placeholder="e.g. 150"
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
        <Field label="OT multiplier" hint="e.g. 1.5">
          <input
            type="text"
            inputMode="decimal"
            value={form.otMultiplier}
            onChange={(e) => handleField("otMultiplier", e.target.value)}
            placeholder="1.5"
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
        <Field label="Primary unit">
          <select
            value={form.unit}
            onChange={(e) => handleField("unit", e.target.value)}
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          >
            {UNIT_OPTIONS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Effective date" hint="optional">
          <AdminDateInput
            value={form.effectiveDate}
            onChange={(e) => handleField("effectiveDate", e.target.value)}
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
      </div>
      <Field label="Notes" hint="travel-day premium, kit details, etc.">
        <textarea aria-label="optional"
          value={form.notes}
          onChange={(e) => handleField("notes", e.target.value)}
          rows={3}
          placeholder="optional"
          className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
        />
      </Field>

      {error ? (
        <div className="text-[11px] text-red-300 border border-red-500/40 bg-red-500/10 px-3 py-2 rounded-sm">
          {error}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={status === "sending"}
          className="text-[10px] uppercase tracking-widest px-3 py-1.5 border border-card-border text-chrome hover:text-white hover:border-chrome rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={status === "sending"}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-1.5 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {status === "sending" ? "Saving..." : "Save usual rate"}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] flex items-baseline justify-between gap-2">
        <span>{label}</span>
        {hint ? <span className="text-[9px] text-chrome normal-case tracking-normal">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}
