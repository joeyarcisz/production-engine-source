"use client";

/**
 * Phase 5: project-page Bookings section.
 *
 * Owns the form open/close state, the bookings list state, and the
 * empty-vs-populated rendering decision. Two render branches:
 *
 *   - Empty (no bookings AND form closed): one-line compact strip
 *     with "Book a person" action on the right. Per Rule 1 + Rule 5.
 *
 *   - Populated (at least one booking) OR form open: full section
 *     header with action button + list (when populated) + form
 *     (when open). The full-section header keeps the action button
 *     reachable while the producer reviews existing bookings.
 *
 * Loads bookings via GET /api/production/projects/[id]/bookings on
 * mount. After successful create, prepends the new booking to local
 * state so the producer sees their booking immediately without a
 * full route refresh.
 */
import { useEffect, useState } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import BookPersonForm, { type CreatedBooking } from "./BookPersonForm";
import ProjectBookingsList from "./ProjectBookingsList";

interface Props {
  projectId: string;
  /** The roster above this section shows booked dates; it needs to hear about a new one. */
  onCreated?: (booking: CreatedBooking) => void;
}

export default function BookingsSection({ projectId, onCreated }: Props) {
  const [bookings, setBookings] = useState<CreatedBooking[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/production/projects/${projectId}/bookings`, {
      credentials: "include",
    })
      .then(async (r) => {
        if (!r.ok) throw new ApiMessageError(await readApiError(r, "Bookings could not be loaded. Try again."));
        return r.json() as Promise<{ bookings: CreatedBooking[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        setBookings(data.bookings);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(displayErrorMessage(err, "Bookings could not be loaded. Try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, retryKey]);

  const isEmpty = bookings != null && bookings.length === 0;
  const isLoading = bookings == null;

  function handleCreated(newBooking: CreatedBooking) {
    setBookings((prev) => (prev ? [newBooking, ...prev] : [newBooking]));
    setFormOpen(false);
    onCreated?.(newBooking);
  }

  // Phase 6: after a successful cancel, locally flip the booking's
  // cancelledAt so the row drops to its "Cancelled" treatment without
  // a full route refresh. The cancellationReason isn't returned to the
  // list state here (the inline form has it but doesn't pass it back);
  // a route refresh would surface it. For now the producer sees the
  // status change immediately, which is what matters most.
  function handleCancelled(bookingId: string) {
    const now = new Date().toISOString();
    setBookings((prev) =>
      prev
        ? prev.map((b) =>
            b.id === bookingId ? { ...b, cancelledAt: now } : b,
          )
        : prev,
    );
  }

  function handleDeleted(bookingId: string) {
    setBookings((prev) =>
      prev ? prev.filter((b) => b.id !== bookingId) : prev,
    );
  }

  if (error) {
    return (
      <section aria-label="Bookings" className="rounded border border-card-border/60 bg-card/40 p-4">
        <LoadFailureNotice
          what="bookings for this project"
          detail={error}
          onRetry={() => {
            setError(null);
            setBookings(null);
            setRetryKey((current) => current + 1);
          }}
        />
      </section>
    );
  }

  if (isLoading) {
    return (
      <section className="rounded border border-card-border/60 bg-card/40 px-4 py-2.5">
        <span className="text-[10px] uppercase tracking-[0.18em] text-muted font-[family-name:var(--font-heading)]">
          Bookings
        </span>
        <p role="status" className="mt-1 text-xs text-muted">Loading bookings...</p>
      </section>
    );
  }

  if (isEmpty && !formOpen) {
    return (
      <section className="rounded border border-card-border/60 bg-card/40 flex items-center justify-between gap-3 px-4 py-2">
        <div className="flex items-center gap-3">
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted font-[family-name:var(--font-heading)]">
            Bookings
          </span>
          <span className="text-[10px] uppercase tracking-widest text-muted/70 font-[family-name:var(--font-heading)]">
            no bookings yet
          </span>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="text-[10px] uppercase tracking-widest border border-chrome text-chrome hover:text-white hover:bg-chrome/10 px-3 py-1 rounded-sm font-[family-name:var(--font-heading)] transition-colors"
        >
          Book a person
        </button>
      </section>
    );
  }

  return (
    <section className="rounded border border-card-border bg-card overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-card-border">
        <div className="flex items-center gap-2">
          <span className="text-[9px] uppercase tracking-[0.22em] font-bold px-2 py-0.5 border border-steel/80 text-white bg-steel/10 rounded-sm font-[family-name:var(--font-heading)]">
            Booked
          </span>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Bookings
          </h2>
          {bookings && bookings.length > 0 ? (
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {bookings.length} {bookings.length === 1 ? "booking" : "bookings"}
            </span>
          ) : null}
        </div>
        {!formOpen ? (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
          >
            Book a person
          </button>
        ) : null}
      </header>

      {bookings && bookings.length > 0 ? (
        <div className="p-4">
          <ProjectBookingsList
            bookings={bookings}
            projectId={projectId}
            onCancelled={handleCancelled}
            onDeleted={handleDeleted}
          />
        </div>
      ) : null}

      {formOpen ? (
        <div className="p-4 border-t border-card-border">
          <BookPersonForm
            projectId={projectId}
            onCreated={handleCreated}
            onCancel={() => setFormOpen(false)}
          />
        </div>
      ) : null}
    </section>
  );
}
