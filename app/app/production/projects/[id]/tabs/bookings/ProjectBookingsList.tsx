"use client";

/**
 * Phase 5: rendered list of Bookings on this project.
 *
 * Pure presentational. Receives a Booking[] from BookingsSection and
 * renders one row per booking with: Person displayName, projection
 * (Crew | Cast), date range, locked rate, variance signal vs Standing
 * at lock.
 *
 * When the array is empty, returns null. The strip-vs-card decision
 * lives in BookingsSection per Rule 1; this component just renders
 * the populated list when there is one.
 */
import Link from "next/link";
import type { CreatedBooking } from "./BookPersonForm";
import BookingCancellationInline from "@/app/app/people/[id]/sections/BookingCancellationInline";
import BookingDeleteInline from "@/app/app/people/[id]/sections/BookingDeleteInline";

interface Props {
  bookings: CreatedBooking[];
  projectId: string;
  onCancelled: (bookingId: string) => void;
  onDeleted: (bookingId: string) => void;
}

function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(iso: string | null, timeZone?: string): string {
  if (!iso) return "?";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "?";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
}

function isUtcMidnight(date: Date): boolean {
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0
    && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
}

function formatBookingDates(startDate: string | null, endDate: string | null): string {
  if (!startDate && !endDate) return "dates not on file";
  const start = new Date(startDate ?? "");
  const end = new Date(endDate ?? "");
  const endAtMidnight = isUtcMidnight(end);
  const endAtDayEnd = end.getUTCHours() === 23 && end.getUTCMinutes() === 59
    && end.getUTCSeconds() === 59 && end.getUTCMilliseconds() === 999;

  // BookPersonForm stores calendar dates as UTC day boundaries. A blank end
  // becomes the next midnight, which is exclusive, not a second booked day.
  const calendarDays = isUtcMidnight(start) && (!endDate || (
    end.getTime() > start.getTime() && (endAtMidnight || endAtDayEnd)
  ));
  const displayEnd = calendarDays && endDate && endAtMidnight
    ? new Date(end.getTime() - 1).toISOString()
    : endDate;
  const timeZone = calendarDays ? "UTC" : undefined;
  const first = formatShortDate(startDate, timeZone);
  const last = displayEnd ? formatShortDate(displayEnd, timeZone) : null;
  if (calendarDays && last === first) return first;
  return `${first}${last ? ` - ${last}` : ""}`;
}

export default function ProjectBookingsList({
  bookings,
  projectId,
  onCancelled,
  onDeleted,
}: Props) {
  if (bookings.length === 0) return null;
  return (
    <div className="divide-y divide-card-border border border-card-border bg-card rounded-sm">
      {bookings.map((b) => (
        <BookingRow
          key={b.id}
          booking={b}
          projectId={projectId}
          onCancelled={() => onCancelled(b.id)}
          onDeleted={() => onDeleted(b.id)}
        />
      ))}
    </div>
  );
}

function BookingRow({
  booking,
  projectId,
  onCancelled,
  onDeleted,
}: {
  booking: CreatedBooking;
  projectId: string;
  onCancelled: () => void;
  onDeleted: () => void;
}) {
  const projection = booking.crewMember ? "crew" : booking.castMember ? "cast" : null;
  // Cast and Talent are merged at the producer-facing level; the
  // underlying enum value stays "cast" until Phase 7 schema merger.
  const projectionLabel = projection === "crew" ? "Crew" : projection === "cast" ? "Talent" : "?";
  const projectionClass =
    projection === "crew"
      ? "border-amber-500/40 text-amber-400"
      : "border-emerald-500/40 text-emerald-400";

  const personId =
    booking.crewMember?.person?.id ?? booking.castMember?.person?.id ?? null;
  const displayName =
    booking.crewMember?.person?.displayName ??
    booking.castMember?.person?.displayName ??
    booking.crewMember?.name ??
    booking.castMember?.name ??
    "Unknown person";

  const variance =
    booking.standingDayRateCentsAtLock != null && booking.rate != null
      ? booking.rate - booking.standingDayRateCentsAtLock
      : null;
  const cancelled = booking.cancelledAt != null;

  return (
    <article className="px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${projectionClass}`}
            >
              {projectionLabel}
            </span>
            {personId ? (
              <Link
                href={`/app/people/${personId}`}
                className="text-[13px] uppercase tracking-[0.08em] font-[family-name:var(--font-heading)] font-bold text-white hover:text-steel transition-colors truncate"
              >
                {displayName}
              </Link>
            ) : (
              <span className="text-[13px] uppercase tracking-[0.08em] font-[family-name:var(--font-heading)] font-bold text-white truncate">
                {displayName}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap text-[12px] text-chrome">
            <span>
              {formatBookingDates(booking.startDate, booking.endDate)}
            </span>
            <span className="text-card-border">|</span>
            <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border border-steel/40 text-white rounded-sm font-[family-name:var(--font-heading)]">
              Booked
            </span>
            {booking.rate != null ? (
              <span className="text-white tabular-nums font-medium">
                {formatCents(booking.rate)} day rate
              </span>
            ) : (
              <span className="text-muted text-[11px]">rate not on file</span>
            )}
          </div>
          {variance != null ? (
            <div className="text-[11px] flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="text-muted">
                Usual rate at lock:{" "}
                <span className="text-chrome tabular-nums">
                  {formatCents(booking.standingDayRateCentsAtLock ?? 0)}
                </span>
              </span>
              <span className="text-card-border">|</span>
              <span
                className={`tabular-nums font-medium ${
                  variance === 0
                    ? "text-muted"
                    : variance > 0
                      ? "text-amber-300"
                      : "text-cyan-300"
                }`}
              >
                {variance === 0
                  ? "matches usual rate"
                  : `${variance > 0 ? "+" : "-"}${formatCents(Math.abs(variance))} variance`}
              </span>
              {booking.rateVarianceRationale ? (
                <>
                  <span className="text-card-border">|</span>
                  <span className="text-chrome italic">
                    &ldquo;{booking.rateVarianceRationale}&rdquo;
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="shrink-0 flex flex-col items-end gap-1">
          <span
            className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${
              cancelled
                ? "border-red-500/40 text-red-300"
                : "border-emerald-500/40 text-emerald-400"
            }`}
          >
            {cancelled ? "Cancelled" : "Active"}
          </span>
          {!cancelled ? (
            <BookingCancellationInline
              projectId={projectId}
              bookingId={booking.id}
              onCancelled={onCancelled}
            />
          ) : (
            <BookingDeleteInline
              projectId={projectId}
              bookingId={booking.id}
              onDeleted={onDeleted}
            />
          )}
        </div>
      </div>
      {booking.notes ? (
        <p className="mt-1.5 text-[12px] text-chrome leading-relaxed whitespace-pre-wrap">
          {booking.notes}
        </p>
      ) : null}
      {cancelled && booking.cancellationReason ? (
        <p className="mt-1.5 text-[11px] text-muted italic">
          &ldquo;{booking.cancellationReason}&rdquo;
        </p>
      ) : null}
    </article>
  );
}
