"use client";

/**
 * Phase 5: BookPersonForm.
 *
 * Producer-facing form to lock a Booking on this Project for a
 * specific Person. The form:
 *
 *   1. Captures Person via PersonPickerInput.
 *   2. On selection, pre-fills the day rate from the Person's active
 *      Standing rate card (when one exists). The unit defaults to
 *      "DAY". The projection defaults to whatever the picker resolved
 *      (crew if the Person has a crew projection; otherwise cast).
 *   3. Computes the variance against Standing inline as the producer
 *      types the rate. Three states:
 *        - matches Standing: muted text
 *        - +$X over Standing: warm amber
 *        - -$X under Standing: cool cyan
 *      The same variance machinery runs server-side via
 *      computeLockEventSnapshot, which is the source of truth.
 *   4. Polls /api/production/people/[id]/conflicts whenever the date
 *      range is set, surfacing overlapping Holds/Bookings inline.
 *   5. Submits to POST /api/production/projects/[id]/bookings.
 *
 * On success: calls onCreated with the created Booking record and
 * snapshot, then closes itself.
 *
 * Default state per Rule 5: this form is mounted by BookingsSection
 * only when the producer has clicked the action button. It does NOT
 * render on initial page load.
 */
import { useMemo, useState } from "react";
import { displayErrorMessage } from "@/lib/safe-error";
import { dollarsToCents } from "@/lib/money";
import PersonPickerInput, { type PickerResult } from "./PersonPickerInput";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import BookingConflictWarning from "./BookingConflictWarning";

export interface CreatedBooking {
  id: string;
  startDate: string | null;
  endDate: string | null;
  rate: number | null;
  currency: string;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  standingDayRateCentsAtLock: number | null;
  rateVarianceRationale: string | null;
  crewMember: {
    id: string;
    name: string;
    personId: string | null;
    person: { id: string; displayName: string } | null;
  } | null;
  castMember: {
    id: string;
    name: string;
    personId: string | null;
    person: { id: string; displayName: string } | null;
  } | null;
}

interface Props {
  projectId: string;
  onCreated: (booking: CreatedBooking) => void;
  onCancel: () => void;
}

function formatCents(cents: number): string {
  const dollars = cents / 100;
  return dollars.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function dollarsToCentsOrNull(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;
  try {
    const cents = dollarsToCents(trimmed);
    return cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}

export default function BookPersonForm({ projectId, onCreated, onCancel }: Props) {
  const [person, setPerson] = useState<PickerResult | null>(null);
  const [projection, setProjection] = useState<"crew" | "cast">("crew");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dayRateDollars, setDayRateDollars] = useState("");
  const [notes, setNotes] = useState("");
  const [rationale, setRationale] = useState("");
  const [status, setStatus] = useState<"idle" | "submitting" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handlePersonSelected(picked: PickerResult) {
    // The picker clears itself by sending a blank candidate. `key` is the only
    // field that is always present on a real one: a crew row with no Person
    // carries a null id.
    if (!picked.key) {
      setPerson(null);
      setDayRateDollars("");
      return;
    }
    setPerson(picked);
    if (picked.bookableAs.crew) setProjection("crew");
    else if (picked.bookableAs.cast) setProjection("cast");
    if (picked.activeRateCard?.dayRateCents != null) {
      setDayRateDollars((picked.activeRateCard.dayRateCents / 100).toString());
    } else {
      setDayRateDollars("");
    }
  }

  const lockedCents = dollarsToCentsOrNull(dayRateDollars);
  const invalidRate = dayRateDollars.trim().length > 0 && lockedCents === null;
  const standingCents = person?.activeRateCard?.dayRateCents ?? null;
  const varianceCents = useMemo(() => {
    if (lockedCents == null || standingCents == null) return null;
    return lockedCents - standingCents;
  }, [lockedCents, standingCents]);

  const requiresRationale = varianceCents != null && varianceCents !== 0;

  const personSelected = person != null && person.key !== "";
  const canSubmit =
    personSelected &&
    (projection === "crew" ? person?.bookableAs.crew != null : person?.bookableAs.cast != null) &&
    startDate.length > 0 &&
    (endDate.length === 0 || endDate >= startDate) &&
    lockedCents != null &&
    status !== "submitting";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !person) return;
    setStatus("submitting");
    setErrorMsg(null);
    try {
      const r = await fetch(`/api/production/projects/${projectId}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          // A candidate with no Person is identified by the crew row instead;
          // the booking POST resolves or creates the Person at lock time.
          ...(person.personId
            ? { personId: person.personId }
            : { crewMemberId: person.bookableAs.crew?.id }),
          projection,
          startDate,
          endDate: endDate || null,
          dayRateCents: lockedCents,
          currency: "USD",
          notes: notes.trim() || null,
          rateVarianceRationale:
            requiresRationale && rationale.trim().length > 0 ? rationale.trim() : null,
        }),
      });
      const body = (await r.json().catch(() => ({}))) as {
        booking?: CreatedBooking;
        error?: string;
      };
      if (!r.ok || !body.booking) {
        setStatus("error");
        setErrorMsg(body.error ?? "The booking could not be created. Try again.");
        return;
      }
      onCreated(body.booking);
    } catch (err) {
      setStatus("error");
      setErrorMsg(displayErrorMessage(err, "The booking could not be created. Try again."));
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 border border-card-border bg-card rounded-sm p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Book a person
        </h3>
        <button
          type="button"
          onClick={onCancel}
          disabled={status === "submitting"}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
        >
          Close
        </button>
      </div>

      <Field label="Person" required>
        <PersonPickerInput
          selected={personSelected ? person : null}
          onSelect={handlePersonSelected}
        />
      </Field>

      {person && person.bookableAs.crew && person.bookableAs.cast ? (
        <Field label="Book as" hint="this Person carries multiple bookable roles">
          <div className="flex items-center gap-2">
            <ProjectionToggle
              active={projection === "crew"}
              label={`Crew${person.bookableAs.crew.role ? ` (${person.bookableAs.crew.role})` : ""}`}
              onClick={() => setProjection("crew")}
            />
            <ProjectionToggle
              active={projection === "cast"}
              label={`Talent${person.bookableAs.cast.role ? ` (${person.bookableAs.cast.role})` : ""}`}
              onClick={() => setProjection("cast")}
            />
          </div>
        </Field>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Start date" required>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
        <Field label="End date" hint="leave blank for single-day booking">
          <AdminDateInput
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            min={startDate || undefined}
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
      </div>

      <BookingConflictWarning
        personId={personSelected ? (person?.personId ?? null) : null}
        crewMemberId={personSelected ? (person?.bookableAs.crew?.id ?? null) : null}
        startDate={startDate}
        endDate={endDate}
      />

      <Field
        label="Day rate (USD)"
        required
        hint={
          standingCents != null
            ? `Usual rate: ${formatCents(standingCents)} per day`
            : "no usual rate on file"
        }
      >
        <div className="flex items-center gap-3">
          <input aria-label="e.g. 1200"
            type="text"
            inputMode="decimal"
            value={dayRateDollars}
            onChange={(e) => setDayRateDollars(e.target.value)}
            placeholder="e.g. 1200"
            aria-invalid={invalidRate || undefined}
            aria-describedby="project-booking-rate-help"
            className="flex-1 bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
          <VarianceInline standingCents={standingCents} varianceCents={varianceCents} />
        </div>
        <p
          id="project-booking-rate-help"
          role={invalidRate ? "alert" : undefined}
          className={`text-xs leading-relaxed ${invalidRate ? "text-red-300" : "text-muted"}`}
        >
          {invalidRate
            ? "Enter a valid USD amount, such as 1,200.50. The rate cannot be negative."
            : "Enter the agreed day rate in USD. Commas, a dollar sign, and cents are accepted."}
        </p>
      </Field>

      {requiresRationale ? (
        <Field
          label="Why this rate"
          hint="optional"
        >
          <textarea aria-label="travel-day premium, retainer overlap, scope-specific bid..."
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={2}
            placeholder="travel-day premium, retainer overlap, scope-specific bid..."
            className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
          />
        </Field>
      ) : null}

      <Field label="Notes" hint="optional">
        <textarea aria-label="rate includes kit, travel TBD, etc."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder="rate includes kit, travel TBD, etc."
          className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
        />
      </Field>

      {errorMsg ? (
        <div className="text-[11px] text-red-300 border border-red-500/40 bg-red-500/10 px-3 py-2 rounded-sm">
          {errorMsg}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={status === "submitting"}
          className="text-[10px] uppercase tracking-widest px-3 py-1.5 border border-card-border text-chrome hover:text-white hover:border-chrome rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSubmit}
          className={`text-[10px] uppercase tracking-widest px-4 py-1.5 rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
            canSubmit
              ? "bg-steel text-[#0A0A0A] hover:bg-white"
              : "bg-card-border text-muted cursor-not-allowed"
          }`}
        >
          {status === "submitting" ? "Booking..." : "Confirm booking"}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] flex items-baseline justify-between gap-2">
        <span>
          {label}
          {required ? <span className="text-amber-300 ml-1">*</span> : null}
        </span>
        {hint ? (
          <span className="text-[9px] text-chrome normal-case tracking-normal">{hint}</span>
        ) : null}
      </span>
      {children}
    </label>
  );
}

function ProjectionToggle({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-[10px] uppercase tracking-widest px-3 py-1.5 border rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
        active
          ? "border-steel text-white bg-steel/10"
          : "border-card-border text-muted hover:text-chrome hover:border-chrome"
      }`}
    >
      {label}
    </button>
  );
}

function VarianceInline({
  standingCents,
  varianceCents,
}: {
  standingCents: number | null;
  varianceCents: number | null;
}) {
  if (standingCents == null || varianceCents == null) return null;
  if (varianceCents === 0) {
    return (
      <span className="text-[11px] text-muted whitespace-nowrap">matches usual rate</span>
    );
  }
  const sign = varianceCents > 0 ? "+" : "-";
  const tone = varianceCents > 0 ? "text-amber-300" : "text-[#2f6b7a]";
  return (
    <span className={`text-[11px] tabular-nums whitespace-nowrap ${tone}`}>
      {`${sign}${formatCents(Math.abs(varianceCents))} ${varianceCents > 0 ? "over" : "under"} usual rate`}
    </span>
  );
}
